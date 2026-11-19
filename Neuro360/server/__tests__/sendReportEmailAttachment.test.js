const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function createFixture({ queueError = null, emailConfigured = true, patientId = 'patient-1' } = {}) {
  const source = fs.readFileSync(require.resolve('../index.js'), 'utf8');
  const start = source.indexOf("app.post('/api/send-report-email',");
  const end = source.indexOf('\n});', start);
  let handler;
  let queuedJob;
  let sendCount = 0;
  vm.runInNewContext(source.slice(start, end + '\n});'.length), {
    app: { post: (_path, _auth, _access, callback) => { handler = callback; } },
    authMiddleware() {},
    patientNotificationAccess: () => () => {},
    supabase: {
      from(table) {
        assert.equal(table, 'report_email_jobs');
        return { insert: async job => { queuedJob = job; return { error: queueError }; } };
      },
    },
    stagingEmailTransporter: emailConfigured ? { async sendMail() { sendCount++; } } : null,
    EMAIL_FROM: { address: 'sender@example.test', name: 'LBL' },
    APP_URL: 'https://limitlessbrainlab.com',
    INTERNAL_COPY_EMAIL: 'audit@example.test',
    process: { env: {} },
    Buffer,
    URL,
    randomUUID: () => 'job-1',
    console: { log() {}, error() {} },
  });

  return {
    get queuedJob() { return queuedJob; },
    get sendCount() { return sendCount; },
    async request() {
      const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
      };
      await handler({
        user: { id: 'admin-1', role: 'super_admin' },
        authorizedPatient: { id: 'patient-1', email: 'patient@example.test' },
        reportAttachmentRef: { bucket: 'neurosense-reports', path: 'reports/patient/report.pdf' },
        body: { patientId, clinicName: 'Clinic', clinicEmail: 'clinic@example.test', reportUrl: 'https://stage.example.test/report.pdf', reportType: 'neurosense' },
      }, res);
      return res;
    },
  };
}

test('report email request durably queues the authorized report without waiting for SMTP', async () => {
  const fixture = createFixture();
  const response = await fixture.request();
  assert.equal(response.statusCode, 202);
  assert.deepEqual(JSON.parse(JSON.stringify(response.body)), {
    success: true,
    status: 'queued',
    jobId: 'job-1',
    message: 'Report email queued and will be delivered in the background',
  });
  assert.equal(fixture.queuedJob.patient_id, 'patient-1');
  assert.equal(fixture.queuedJob.requested_by, 'admin-1');
  assert.equal(fixture.queuedJob.report_bucket, 'neurosense-reports');
  assert.equal(fixture.queuedJob.report_path, 'reports/patient/report.pdf');
  assert.equal(fixture.queuedJob.report_type, 'neurosense');
  assert.equal(fixture.sendCount, 0);
});

test('queue insert failure is returned as an error, never a false queued success', async () => {
  const fixture = createFixture({ queueError: new Error('database unavailable') });
  const response = await fixture.request();
  assert.equal(response.statusCode, 502);
  assert.equal(response.body.success, false);
  assert.equal(fixture.sendCount, 0);
});

test('report emails cannot queue a validated attachment for a different patient', async () => {
  const fixture = createFixture({ patientId: 'different-patient' });
  assert.equal((await fixture.request()).statusCode, 403);
  assert.equal(fixture.queuedJob, undefined);
});

test('the Vercel report endpoints bypass its upstream rewrite and local PDFs use the configured staging origin', () => {
  const { rewrites } = require('../../vercel.json');
  const upstream = new RegExp(`^${rewrites[0].source.replace(':path', '')}$`);
  assert.equal(upstream.test('/api/send-report-email'), false);
  assert.equal(upstream.test('/api/report-email-status'), false);
  assert.equal(upstream.test('/api/health'), true);

  const source = fs.readFileSync(require.resolve('../../api/send-report-email.js'), 'utf8');
  const start = source.indexOf('function parseReportReference(');
  const end = source.indexOf('export default', start);
  const parse = vm.runInNewContext(`${source.slice(start, end)}\nparseReportReference`, { URL, process: { env: {} } });
  const supabase = 'https://staging-db.example.test';
  const backend = 'https://staging-render.example.test';
  assert.equal(parse('/uploads/report.pdf', supabase, backend).downloadUrl, `${backend}/uploads/report.pdf`);
  assert.throws(() => parse('https://production.example.test/uploads/report.pdf', supabase, backend), /staging backend/);
  assert.throws(() => parse('/uploads/report.pdf', supabase));
});

test('missing SMTP configuration does not claim the queue accepted a job', async () => {
  const fixture = createFixture({ emailConfigured: false });
  const response = await fixture.request();
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.success, false);
  assert.equal(fixture.queuedJob, undefined);
});

test('temporary attachment cleanup continues without SMTP and logs removal failures', async () => {
  const source = fs.readFileSync(require.resolve('../index.js'), 'utf8');
  const start = source.indexOf('async function pollReportEmailQueue(');
  const end = source.indexOf('\napp.listen(', start);
  const attachmentPath = 'stale-job/report.pdf';
  const errors = [];
  let removals = 0;
  let deliveryClaims = 0;
  const context = {
    stagingEmailTransporter: {},
    reportEmailQueueBusy: {},
    databaseRouteStore: { run: (_context, work) => work() },
    console: { error: (_message, details) => errors.push(details) },
    supabase: {
      async rpc(name) {
        if (name === 'claim_report_email_attachment_cleanup') return { data: [{ attachment_path: attachmentPath }] };
        assert.equal(name, 'claim_report_email_jobs');
        deliveryClaims++;
        return { data: [] };
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, 'report-email-attachments');
          return {
            async remove(paths) {
              assert.equal(paths.length, 1);
              assert.equal(paths[0], attachmentPath);
              removals++;
              return { error: removals === 1 ? new Error('Storage unavailable') : null };
            },
          };
        },
      },
    },
  };
  const poll = vm.runInNewContext(`${source.slice(start, end)}\npollReportEmailQueue`, context);

  await poll();
  context.stagingEmailTransporter = null;
  await poll();
  assert.deepEqual(errors, ['Storage unavailable']);
  assert.equal(deliveryClaims, 1);
  assert.equal(removals, 2);
});

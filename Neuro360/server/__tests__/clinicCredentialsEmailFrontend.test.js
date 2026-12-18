const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('admin password changes send credentials with the current admin session', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../src/components/admin/ClinicManagement.jsx'), 'utf8');
  const start = source.indexOf('  const sendCredentialsEmail = async (');
  const end = source.indexOf('\n  const ', start + 10);
  assert.ok(start >= 0 && end > start);
  let request;
  const context = {
    getBaseUrl: () => 'https://backend.example',
    supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'admin-token' } } }) } },
    fetch: async (url, options) => { request = { url, options }; return { json: async () => ({ success: true }) }; },
    canonicalUrlForEnv: () => 'https://app.example', resolveEnv: () => 'staging', getOriginUrl: () => 'https://app.example',
    console
  };
  const send = vm.runInNewContext(source.slice(start, end) + '\nsendCredentialsEmail', context);
  await send({ name: 'Test', email: 'test@example.com' }, 'Admin@123', null);
  assert.equal(request.options.headers.Authorization, 'Bearer admin-token');
  assert.equal(JSON.parse(request.options.body).password, 'Admin@123');
});

test('admin creation sends welcome and the chosen password, and reports delivery failures', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../src/components/admin/ClinicManagement.jsx'), 'utf8');
  const start = source.indexOf('  const handleCreateClinic = async (data) => {');
  const end = source.indexOf('\n  const handleEditClinic', start);
  assert.ok(start >= 0 && end > start);
  const code = source.slice(start, end).replaceAll('import.meta.env.VITE_API_URL', 'undefined').replaceAll('import.meta.env.PROD', 'true');
  for (const welcomeOk of [true, false]) {
    let sentPassword;
    const notices = [];
    const context = {
      clinics: [], DatabaseService: { add: async () => ({ id: 'test' }) },
      credentialRpc: { claimCredentials: async () => true },
      setShowModal: () => {}, reset: () => {}, getOriginUrl: () => 'https://app.example',
      fetch: async () => ({ ok: welcomeOk, json: async () => ({ success: welcomeOk }) }),
      sendCredentialsEmail: async (_clinic, password) => { sentPassword = password; },
      toast: { success: message => notices.push(['success', message]), error: message => notices.push(['error', message]) },
      loadClinics: async () => {}, onUpdate: null, console, Date
    };
    const create = vm.runInNewContext(code + '\nhandleCreateClinic', context);
    await create({ name: 'Test', email: 'test@example.com', password: 'Chosen@123' });
    assert.equal(sentPassword, 'Chosen@123');
    assert.equal(notices[0][0], welcomeOk ? 'success' : 'error');
  }
});

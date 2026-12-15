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

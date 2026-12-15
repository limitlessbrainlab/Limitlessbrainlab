const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function resolver(row) {
  let saved;
  const supabase = { from: () => ({
    select: () => ({ eq: () => ({ limit: async () => ({ data: [row] }) }) }),
    update: value => ({ eq: async () => { saved = value; return {}; } })
  }) };
  const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  const code = source.slice(source.indexOf('async function resolveClinicCredential('), source.indexOf("app.post('/api/clinic-credentials'"));
  const context = { supabase, bcrypt: { hash: async value => `hash:${value}` }, module: { exports: {} } };
  vm.runInNewContext(code + '\nmodule.exports = resolveClinicCredential;', context);
  return { resolve: context.module.exports, saved: () => saved };
}

test('approval sends the password entered for the clinic', async () => {
  const f = resolver({ id: '1', password: 'existing-hash', plain_password: 'Admin@123' });
  assert.equal(await f.resolve(null, 'clinic@example.com'), 'Admin@123');
  assert.equal(f.saved().password, 'hash:Admin@123');
});

test('approval generates a password only for a passwordless clinic', async () => {
  const f = resolver({ id: '1', password: null, plain_password: null });
  const password = await f.resolve(null, 'clinic@example.com');
  assert.equal(password.length, 12);
  assert.equal(f.saved().password, `hash:${password}`);
});

test('approval does not overwrite an existing password that cannot be recovered', async () => {
  const f = resolver({ id: '1', password: 'existing-hash', plain_password: null });
  await assert.rejects(f.resolve(null, 'clinic@example.com'), /existing password is unavailable/i);
  assert.equal(f.saved(), undefined);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../src/components/clinic/SubscriptionTab.jsx'), 'utf8');
const getPackages = source.match(/const getPackages = \(\) => \{[\s\S]*?\n  \};/)[0];
function visible(dbPackages, clinicType) {
  return vm.runInNewContext(`${getPackages}\ngetPackages()`, { dbPackages, clinicType });
}

test('each account type sees only its own packages, including non-5-report packages', () => {
  const partner = [{ id: 'partner-5', reports: 5 }, { id: 'partner-10', reports: 10 }];
  const clinic = [{ id: 'clinic-5', reports: 5 }];
  assert.equal(visible({ lbl_partner: partner, lbl_clinic: clinic }, 'lbl_partner'), partner);
  assert.equal(visible({ lbl_partner: partner, lbl_clinic: clinic }, 'lbl_clinic'), clinic);
  assert.equal(visible({ lbl_partner: partner }, 'lbl_clinic').length, 0);
  assert.equal(visible({ lbl_partner: partner }, null).length, 0);
});

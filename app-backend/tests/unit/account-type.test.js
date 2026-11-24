const { test } = require('node:test');
const assert = require('node:assert/strict');
const { accountType } = require('../../src/shared/account-type');
const { safeUser } = require('../../src/features/auth/owner-onboarding');

test('identifies an invited manager before and after approval without changing the workspace role', () => {
  for (const status of ['draft', 'pending', 'approved', 'rejected']) {
    const manager = { role: 'owner', owner_application_status: status, onboarding_profile: { applicantType: 'manager' } };
    assert.equal(accountType(manager), 'manager');
    const response = safeUser(manager);
    assert.equal(response.account_type, 'manager');
    assert.equal(response.role, 'owner');
    assert.equal(response.onboarding_profile, undefined);
  }
  assert.equal(accountType({ role: 'owner', account_type: 'manager' }), 'manager');
  assert.equal(accountType({ role: 'owner' }), 'owner');
  assert.equal(accountType({ role: 'owner', onboarding_profile: { applicantType: 'owner' } }), 'owner');
});

test('manager presentation metadata cannot change other authorization roles', () => {
  for (const role of ['tenant', 'admin', 'guest']) {
    assert.equal(accountType({ role, account_type: 'manager', onboarding_profile: { applicantType: 'manager' } }), role);
  }
  const response = safeUser({ role: 'owner', onboarding_profile: { applicantType: 'manager' }, password_hash: 'private', mfa_secret: 'private' });
  assert.equal(response.password_hash, undefined);
  assert.equal(response.mfa_secret, undefined);
});

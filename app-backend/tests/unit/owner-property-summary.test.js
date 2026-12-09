const test = require('node:test');
const assert = require('node:assert/strict');
const { state } = require('../../src/features/properties/permit-compliance');

test('historic permit dates do not determine listing availability', () => {
  const property = { status: 'approved', permit_workflow_enabled: true, permit_verified_year: 2024 };
  const today = '2025-07-01';
  assert.equal(state(property, false, today).status, 'expired');
  assert.equal(state(property, false, today).can_accept_new_requests, true);
  assert.equal(state({ ...property, permit_verified_year: null }, false, today).can_accept_new_requests, true);
  assert.equal(state({ ...property, status: 'pending' }, false, today).can_accept_new_requests, false);
  assert.equal(state({ ...property, owner_deactivated: true }, false, today).can_accept_new_requests, false);
});

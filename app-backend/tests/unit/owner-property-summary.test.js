const test = require('node:test');
const assert = require('node:assert/strict');
const { annotate } = require('../../src/features/properties/permit-compliance');
const { manilaToday } = require('../../src/features/payments/rent-reminders');

test('property summaries distinguish corrections, pending renewals and actual listing visibility', async () => {
  const year = Number(manilaToday().slice(0, 4));
  const property = { status: 'approved', permit_workflow_enabled: true };
  const rows = [
    { ...property, id: 1, permit_verified_year: null },
    { ...property, id: 2, permit_verified_year: year },
    { ...property, id: 3, permit_verified_year: year + 1, permit_previous_verified_year: year },
    { ...property, id: 4, permit_verified_year: year - 1 },
    { id: 5, status: 'approved' },
  ];
  const calls = [];
  const result = await annotate(rows, { query: async (sql, parameters) => {
    calls.push({ sql, parameters });
    return { rows: sql.includes("status='pending'")
      ? [{ property_id: '2' }]
      : [{ property_id: '1', status: 'declined' }, { property_id: '2', status: 'pending' }, { property_id: '3', status: 'approved' }, { property_id: '4', status: 'declined' }] };
  } });
  assert.equal(calls.length, 2, 'submission checks must be batched across properties');
  for (const call of calls) assert.deepEqual(call.parameters, [[1, 2, 3, 4]]);
  assert.equal(result[0].permit_correction_needed, true);
  assert.equal(result[0].permit_can_accept_new_requests, false);
  assert.equal(result[1].permit_renewal_pending, true);
  assert.equal(result[1].permit_correction_needed, false);
  assert.equal(result[1].permit_can_accept_new_requests, true, 'pending renewal must not hide an existing current permit');
  assert.equal(result[2].permit_can_accept_new_requests, true, 'next-year permit preserves verified current-year coverage');
  assert.equal(result[3].permit_can_accept_new_requests, false);
  assert.equal(result[3].permit_correction_needed, true);
  assert.equal(result[4], rows[4], 'untracked historical properties are unchanged');
});

test('no permit workflow means no submission queries', async () => {
  const rows = [{ id: 1 }];
  assert.equal(await annotate(rows, { query: () => { throw Error('Unexpected query'); } }), rows);
});

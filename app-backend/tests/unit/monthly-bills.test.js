const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { invoiceGroups } = require('../../src/features/payments/monthly-bills');
const lease = {
  booking_id: 11,
  room_number: '106',
  boarding_house_name: 'House',
  owner_id: 7,
  gcash_number: '09123456789',
  gcash_account_name: 'Owner',
  monthly_rate: '1500.00',
  start_date: '2026-10-14',
  end_date: null,
  rent_due_timing: 'lease_start',
  receipts: [],
};
test('monthly invoice respects first-month due timing and includes arrears plus the next seven days', () => {
  assert.equal(
    invoiceGroups([{ ...lease, rent_due_timing: 'after_first_month' }], [], '2026-10-14').length,
    0,
  );
  const groups = invoiceGroups([lease], [], '2026-11-10');
  assert.equal(groups[0].total, '3000.00');
  assert.deepEqual(
    groups[0].items.map((i) => i.month),
    ['2026-10', '2026-11'],
  );
  assert.equal(groups[0].items[0].status, 'overdue');
  assert.equal(groups[0].items[1].status, 'upcoming');
});
test('pending and unallocated rent never join a payable total, and move-out starts no new bill', () => {
  const pending = invoiceGroups(
    [{ ...lease, receipts: [{ id: 1, month: '2026-10', status: 'pending', amount: '1500.00' }] }],
    [],
    '2026-10-14',
  )[0];
  assert.equal(pending.total, '0.00');
  assert.equal(pending.items[0].status, 'pending');
  assert.equal(
    invoiceGroups(
      [{ ...lease, receipts: [{ id: 1, month: null, status: 'paid', amount: '1500.00' }] }],
      [],
      '2026-10-14',
    )[0].items[0].status,
    'needs_review',
  );
  assert.deepEqual(invoiceGroups([{ ...lease, end_date: '2026-10-14' }], [], '2026-10-14'), []);
});

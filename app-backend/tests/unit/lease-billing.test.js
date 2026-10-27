const assert = require('node:assert/strict');
const { test } = require('node:test');
const { withBilling, validDate } = require('../../src/features/leases/lease-billing');
const base = { start_date: '2026-09-10', end_date: null, monthly_rate: '1500.00', status: 'active', booking_status: 'confirmed' };
const payment = (amount, status = 'paid', extras = {}) => ({ amount, payment_status: status, rent_month: '2026-10', ...extras });
test('uses the lease start day and Philippine current month, never unallocated or test payments', () => {
  const result = withBilling({ ...base, rent_payments: [payment(1500, 'paid', { gateway_livemode: false }), payment(1500, 'paid', { rent_month: null }), payment(1500, 'paid', { rent_month: '2026-09' })] }, '2026-10-11');
  assert.equal(result.due_day, 10); assert.equal(result.current_due_date, '2026-10-10');
  assert.equal(result.current_payment_status, 'overdue'); assert.equal(result.current_paid_amount, 0);
  assert(!('rent_payments' in result));
});
test('sums verified payments in cents and distinguishes paid, partial overdue, unpaid and pending', () => {
  assert.equal(withBilling(base, '2026-10-10').current_payment_status, 'unpaid');
  assert.equal(withBilling(base, '2026-10-01').current_payment_status, 'unpaid');
  const partial = withBilling({ ...base, rent_payments: [payment('1000.01'), payment('49.99')] }, '2026-10-11');
  assert.equal(partial.current_payment_status, 'overdue'); assert.equal(partial.current_remaining_amount, 450);
  assert.equal(withBilling({ ...base, rent_payments: [payment(1000), payment(500)] }, '2026-10-11').current_payment_status, 'paid');
  assert.equal(withBilling({ ...base, rent_payments: [payment(1500, 'pending')] }, '2026-10-11').current_payment_status, 'pending');
  assert.equal(withBilling({ ...base, rent_payments: [payment(1500, 'failed'), payment(1500, 'refunded')] }, '2026-10-11').current_payment_status, 'overdue');
});
test('clamps the 31st to the last day of short months including leap years', () => {
  const lease = { ...base, start_date: '2023-01-31' };
  assert.equal(withBilling(lease, '2026-02-28').current_due_date, '2026-02-28');
  assert.equal(withBilling(lease, '2024-02-29').current_due_date, '2024-02-29');
  assert.equal(withBilling(lease, '2026-04-30').current_due_date, '2026-04-30');
});
test('does not invent a charge for future, inactive, free or expired billing periods', () => {
  for (const extra of [{ start_date: '2026-11-10' }, { status: 'ended' }, { status: 'cancelled' }, { monthly_rate: 0 }, { end_date: '2026-10-10' }, { booking_status: 'completed' }])
    assert.equal(withBilling({ ...base, ...extra }, '2026-10-11').current_payment_status, 'not_due');
});
test('validates real date-only values and tolerates missing legacy data', () => {
  for (const value of ['2026-02-30', 'invalid', null, '2026-10-10T00:00:00Z']) assert.equal(validDate(value), false);
  assert.deepEqual(withBilling({ id: 1 }), { id: 1 });
});

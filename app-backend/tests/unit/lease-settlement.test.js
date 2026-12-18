const {test} = require('node:test');
const assert = require('node:assert/strict');
const {withBilling} = require('../../src/features/leases/lease-billing');

const lease = {
  start_date: '2026-08-31', end_date: '2026-11-30', status: 'ended', booking_status: 'completed',
  monthly_rate: '1000.00', rent_due_timing: 'after_first_month',
  reservation_credit_month: '2026-09-01', reservation_credit_cents: 20000,
  rent_payments: [
    {rent_month:'2026-09', amount:'300.25', payment_status:'paid'},
    {rent_month:'2026-09', amount:'499.75', payment_status:'pending'},
    {rent_month:'2026-10', amount:'1000', payment_status:'paid', gateway_livemode:false},
  ],
  utility_charges: [
    {amount_cents:30000, status:'paid'}, {amount_cents:5000, status:'pending'},
    {amount_cents:2000, status:'failed'}, {amount_cents:1000, status:'refunded'},
  ],
};

test('move-out keeps scheduled arrears, credits only verified payments and stops future rent', () => {
  const result = withBilling(lease, '2027-03-01');
  assert.deepEqual(result.settlement, {
    rent_cents:149975, utility_cents:7000, balance_cents:156975, verified_cents:60025, pending_cents:54975,
  });
  assert.equal(result.current_payment_status, 'not_due');
  assert.ok(!('utility_charges' in result) && !('rent_payments' in result));
  const preview = withBilling({...lease, status:'active', end_date:'2026-10-01'}, '2026-11-30').settlement;
  assert.equal(preview.rent_lines.filter(line => line.due < lease.end_date)
    .reduce((sum, line) => sum + line.amount_cents, 0), result.settlement.rent_cents);
});

test('confirmation clears the remaining balance without reactivating the lease', () => {
  const settled = withBilling({...lease, end_date:'2026-10-01',
    rent_payments:lease.rent_payments.map(p => ({...p, payment_status:'paid'})),
    utility_charges:[{amount_cents:7000, status:'paid'}],
  }, '2027-01-01');
  assert.equal(settled.status,'ended');
  assert.equal(settled.settlement.balance_cents,0);
  assert.equal(settled.settlement.pending_cents,0);
});

const { cents } = require('../payments/payment-fields');
const { manilaToday } = require('../payments/rent-reminders');

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// The billing anchor matches the tenant rent reminders. February/short months
// use their last day; test-mode and unallocated payments never mark rent paid.
function withBilling(lease, today = manilaToday()) {
  const { rent_payments, ...record } = lease;
  if (!validDate(lease.start_date) || !validDate(today)) return record;
  const day = Number(lease.start_date.slice(8));
  const lastDay = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const due = `${today.slice(0, 7)}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
  const fee = cents(lease.monthly_rate);
  const applicable = lease.status === 'active' && ['confirmed', 'checked_in'].includes(lease.booking_status) &&
    lease.start_date <= today && due >= lease.start_date && (!lease.end_date || due < lease.end_date) && fee > 0;
  const payments = (Array.isArray(rent_payments) ? rent_payments : [])
    .filter(payment => payment.rent_month === today.slice(0, 7) && payment.gateway_livemode !== false);
  const paid = payments.filter(payment => payment.payment_status === 'paid')
    .reduce((sum, payment) => sum + (cents(payment.amount) || 0), 0);
  const pending = payments.some(payment => payment.payment_status === 'pending');
  const status = !applicable ? 'not_due' : paid >= fee ? 'paid' : pending ? 'pending' : due < today ? 'overdue' : 'unpaid';
  return { ...record, due_day: day, billing_month: today.slice(0, 7), current_due_date: applicable ? due : null,
    current_payment_status: status, current_paid_amount: paid / 100,
    current_remaining_amount: applicable ? Math.max(0, fee - paid) / 100 : 0 };
}
module.exports = { validDate, withBilling };

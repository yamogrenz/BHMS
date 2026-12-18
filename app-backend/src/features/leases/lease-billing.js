const { cents } = require('../payments/payment-fields');
const { settlement } = require('./lease-settlement');
const {creditForMonth}=require('../bookings/reservation-rules');
const { manilaToday } = require('../payments/rent-reminders');
const { monthlyDueDate, firstRentDueDate, validDate } = require('./rent-schedule');

// The billing anchor matches the tenant rent reminders. February/short months
// use their last day; test-mode and unallocated payments never mark rent paid.
function withBilling(lease, today = manilaToday()) {
  const { rent_payments, utility_charges, ...record } = lease;
  if (!validDate(lease.start_date) || !validDate(today)) return record;
  if (lease.status === 'active' || (lease.status === 'ended' && validDate(lease.end_date)))
    record.settlement = settlement(lease, today);
  const firstDue = firstRentDueDate(lease);
  const due = monthlyDueDate(lease, today.slice(0, 7));
  const day = lease.rent_due_timing === 'month_start' ? 1 : lease.rent_due_timing === 'month_end' ? Number(due.slice(8))
    : Number((lease.rent_due_timing === 'custom' ? lease.rent_due_date : lease.start_date)?.slice(8,10));
  const fee = cents(lease.monthly_rate);
  const applicable = lease.status === 'active' && ['confirmed', 'checked_in'].includes(lease.booking_status) &&
    lease.start_date <= today && firstDue && due >= firstDue && (!lease.end_date || due < lease.end_date) && fee > 0;
  const payments = (Array.isArray(rent_payments) ? rent_payments : [])
    .filter(payment => payment.rent_month === today.slice(0, 7) && payment.gateway_livemode !== false);
  const paid = creditForMonth(lease,today.slice(0,7))+payments.filter(payment => payment.payment_status === 'paid')
    .reduce((sum, payment) => sum + (cents(payment.amount) || 0), 0);
  const pending = payments.some(payment => payment.payment_status === 'pending');
  const status = !applicable ? 'not_due' : paid >= fee ? 'paid' : pending ? 'pending' : due < today ? 'overdue' : 'unpaid';
  return { ...record, first_rent_due_date: firstDue, due_day: Number.isFinite(day) ? day : null, billing_month: today.slice(0, 7), current_due_date: applicable ? due : null,
    current_payment_status: status, current_paid_amount: paid / 100,
    current_remaining_amount: applicable ? Math.max(0, fee - paid) / 100 : 0 };
}
module.exports = { validDate, withBilling };

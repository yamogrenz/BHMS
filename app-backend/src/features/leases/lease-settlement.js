const { cents } = require('../payments/payment-fields');
const { creditForMonth } = require('../bookings/reservation-rules');
const { firstRentDueDate, monthlyDueDate } = require('./rent-schedule');

// A failed retry must never hide a verified receipt for the same utility share.
const utilityReceiptJoin = `LEFT JOIN LATERAL (
  SELECT p.id,p.payment_status FROM payments p WHERE p.utility_charge_id=c.id
  AND p.gateway_livemode IS DISTINCT FROM false
  ORDER BY CASE p.payment_status WHEN 'paid' THEN 0 WHEN 'pending' THEN 1 WHEN 'refunded' THEN 2 ELSE 3 END,
    p.id DESC LIMIT 1
) receipt ON true`;

const monthIndex = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
const monthString = value => Math.floor(value / 12) + '-' + String((value % 12) + 1).padStart(2, '0');

// The move-out date is exclusive, including when it falls on a rent due date.
function rentBalances(lease, receipts, until) {
  const first = firstRentDueDate(lease);
  const rate = cents(lease.monthly_rate);
  if (!first || !(rate > 0) || (lease.status === 'ended' && !lease.end_date)) return [];
  const paid = new Map(), pending = new Map();
  for (const receipt of receipts) {
    if (receipt.status === 'paid')
      paid.set(receipt.month, (paid.get(receipt.month) || 0) + cents(receipt.amount));
    if (receipt.status === 'pending') pending.set(receipt.month, receipt);
  }
  const lines = [];
  for (let index = monthIndex(first); index <= monthIndex(until); index++) {
    const month = monthString(index);
    const due = monthlyDueDate(lease, month);
    if (due > until || (lease.end_date && due >= lease.end_date)) break;
    if (due < first) continue;
    const credit = creditForMonth(lease, month);
    const amount = rate - (paid.get(month) || 0) - credit;
    if (amount > 0) lines.push({ month, due, amount, credit, pending: pending.get(month) });
  }
  return lines;
}

function settlement(lease, today) {
  const receipts = (lease.rent_payments || [])
    .filter(p => p.gateway_livemode !== false)
    .map(p => ({ month: p.rent_month, status: p.payment_status, amount: p.amount }));
  // On confirmation the selected actual date replaces the planned end date.
  // Include all dates through today in the preview so a later move-out agrees with the saved lease.
  const schedule = lease.status === 'active' ? { ...lease, end_date: null } : lease;
  const lines = rentBalances(schedule, receipts, today);
  let verified = 0, pending = 0, utility = 0;
  for (const receipt of receipts) {
    if (receipt.status === 'paid') verified += cents(receipt.amount);
    if (receipt.status === 'pending') pending += cents(receipt.amount);
  }
  for (const charge of lease.utility_charges || []) {
    const amount = Number(charge.amount_cents);
    if (charge.status === 'paid') verified += amount;
    else if (charge.status !== 'refunded') {
      utility += amount;
      if (charge.status === 'pending') pending += amount;
    }
  }
  const rent = lines.reduce((sum, line) => sum + line.amount, 0);
  return {
    rent_cents: rent, utility_cents: utility, balance_cents: rent + utility,
    verified_cents: verified, pending_cents: pending,
    // Preview a different move-out date without a round trip or exposing receipt data.
    ...(lease.status === 'active' && {
      rent_lines: lines.map(({ due, amount }) => ({ due, amount_cents: amount })),
    }),
  };
}

module.exports = { settlement, rentBalances, utilityReceiptJoin };

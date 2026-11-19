const receiving=require('./receiving-accounts');
const {creditSelect,creditForMonth}=require('../bookings/reservation-rules');
const { firstRentDueDate, monthlyDueDate } = require('../leases/rent-schedule');
const { cents, joins, details } = require('./payment-fields');
const { manilaToday } = require('./rent-reminders');
const rentSql = `SELECT l.*,${creditSelect},b.id AS booking_id,b.booking_reference,r.room_number,
 bh.name AS boarding_house_name,bh.owner_id,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,
 to_char(l.start_date,'YYYY-MM-DD') AS start_date,to_char(l.end_date,'YYYY-MM-DD') AS end_date,
 to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_date,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'status',p.payment_status,'month',to_char(p.rent_month,'YYYY-MM')))
 FROM payments p WHERE p.booking_id=b.id AND p.payment_for='rent' AND p.gateway_livemode IS DISTINCT FROM false
 AND p.payment_status IN ('paid','pending')),'[]'::jsonb) AS receipts
 FROM leases l JOIN bookings b ON b.id=l.booking_id JOIN rooms r ON r.id=b.room_id
 JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.tenant_id=$1 AND l.status='active'
 AND b.status IN ('confirmed','checked_in') AND l.monthly_rate>0 ORDER BY b.id`;
const utilitySql = `SELECT c.id,c.booking_id,c.electricity_cents,c.water_cents,
 ub.tenant_count,to_char(ub.billing_month,'YYYY-MM') AS billing_month,
 r.room_number,bh.name AS boarding_house_name,bh.owner_id,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,
 receipt.id AS payment_id,COALESCE(receipt.payment_status,'unpaid') AS payment_status
 FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id
 JOIN rooms r ON r.id=ub.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
 LEFT JOIN LATERAL(SELECT p.id,p.payment_status FROM payments p WHERE p.utility_charge_id=c.id
 ORDER BY CASE p.payment_status WHEN 'paid' THEN 0 WHEN 'pending' THEN 1 WHEN 'refunded' THEN 2 ELSE 3 END,p.id DESC LIMIT 1) receipt ON true
 WHERE c.tenant_id=$1 ORDER BY c.id`;
const monthIndex = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
const monthString = (value) =>
  Math.floor(value / 12) + '-' + String((value % 12) + 1).padStart(2, '0');
function invoiceGroups(leases, utilities, today = manilaToday()) {
  const horizon = new Date(today + 'T00:00:00Z');
  horizon.setUTCDate(horizon.getUTCDate() + 7);
  const until = horizon.toISOString().slice(0, 10),
    lines = [];
  for (const lease of leases) {
    const first = firstRentDueDate(lease);
    if (!first) continue;
    for (let index = monthIndex(first); index <= monthIndex(until); index++) {
      const month = monthString(index),
        due = monthlyDueDate(lease, month);
      if (due < first || due > until || (lease.end_date && due >= lease.end_date)) continue;
      const receipts = (lease.receipts || []).filter((p) => p.month === month);
      const paid = receipts
        .filter((p) => p.status === 'paid')
        .reduce((sum, p) => sum + cents(p.amount), 0);
      const amount = Math.max(0, cents(lease.monthly_rate) - paid - creditForMonth(lease,month)),
        pending = receipts.find((p) => p.status === 'pending');
      if (!amount) continue;
      const unallocated = (lease.receipts || []).some((p) => !p.month);
      lines.push({
        ...lease,
        id: 'rent:' + lease.booking_id + ':' + month,
        type: 'rent',
        reservation_credit_cents:creditForMonth(lease,month),
        month,
        due_date: due,
        amount: (amount / 100).toFixed(2),
        payment_id: pending?.id || null,
        status: pending
          ? 'pending'
          : unallocated
            ? 'needs_review'
            : due < today
              ? 'overdue'
              : due === today
                ? 'due_today'
                : 'upcoming',
        can_pay: !pending && !unallocated,
      });
    }
  }
  for (const charge of utilities) {
    if (['paid', 'refunded'].includes(charge.payment_status)) continue;
    const amount = Number(charge.electricity_cents) + Number(charge.water_cents);
    if (amount <= 0) continue;
    lines.push({
      ...charge,
      id: 'utility:' + charge.id,
      utility_charge_id: charge.id,
      type: 'utility',
      month: charge.billing_month,
      amount: (amount / 100).toFixed(2),
      status: charge.payment_status === 'pending' ? 'pending' : 'unpaid',
      can_pay: charge.payment_status !== 'pending',
    });
  }
  const groups = new Map();
  for (const line of lines) {
    const key = receiving.groupKey(line);
    if (!groups.has(key))
      groups.set(key, {
        key,
        owner_id: line.owner_id,
        ...receiving.config(line),
        gcash_account_name: line.gcash_account_name,
        gcash_number: line.gcash_number,
        items: [],
        total: '0.00',
      });
    // Return only invoice fields, never the underlying lease/receipt data.
    groups.get(key).items.push({
      id: line.id,
      type: line.type,
      booking_id: line.booking_id,
      utility_charge_id: line.utility_charge_id,
      room_number: line.room_number,
      boarding_house_name: line.boarding_house_name,
      month: line.month,
      due_date: line.due_date,
      amount: line.amount,
      reservation_credit_cents:line.reservation_credit_cents,
      status: line.status,
      can_pay: line.can_pay,
      payment_id: line.payment_id,
      electricity_cents: line.electricity_cents,
      water_cents: line.water_cents,
      tenant_count: line.tenant_count,
    });
  }
  return [...groups.values()].map((group) => ({
    ...group,
    total: (
      group.items.filter((i) => i.can_pay).reduce((sum, i) => sum + cents(i.amount), 0) / 100
    ).toFixed(2),
  }));
}
async function loadInvoices(database, tenantId) {
  return invoiceGroups(
    (await database.query(rentSql, [tenantId])).rows,
    (await database.query(utilitySql, [tenantId])).rows,
  );
}
async function groupedDetails(database, record) {
  if (!record.receipt_group_id) return record;
  const items = (
    await database.query(
      `SELECT p.id,to_jsonb(p)->>'public_reference' AS public_reference,to_jsonb(p)->>'utility_charge_id' AS utility_charge_id,p.booking_id,p.amount,p.payment_for,to_char(p.rent_month,'YYYY-MM') AS rent_month,
 p.payment_status,p.proof_image,p.reference_number,${details} ${joins}
 WHERE to_jsonb(p)->>'receipt_group_id'=$1 ORDER BY p.id`,
      [record.receipt_group_id],
    )
  ).rows;
  if (!items.length) return record;
  return {
    ...record,
    id: items[0].id,
    public_reference: items[0].public_reference,
    amount: (items.reduce((sum, p) => sum + cents(p.amount), 0) / 100).toFixed(2),
    payment_for: 'combined',
    rent_month:
      new Set(items.map((item) => item.rent_month)).size === 1 ? items[0].rent_month : null,
    proof_image: items.find((p) => p.proof_image)?.proof_image,
    reference_number: items.find((p) => p.reference_number)?.reference_number,
    allocations: items.map(({ proof_image, ...item }) => item),
  };
}
module.exports = { invoiceGroups, loadInvoices, groupedDetails };

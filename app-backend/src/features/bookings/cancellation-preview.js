const {createHash} = require('node:crypto');
const {cents} = require('../payments/payment-fields');
const {manilaToday} = require('../payments/rent-reminders');
const {fail} = require('./reservation-rules');

// Show the existing cancellation rules before submitting, then validate the
// snapshot again under the inventory lock. A receipt is not verified money.
async function preview(client, b, user) {
  const transient = b.stay_type === 'transient';
  const manager = user.role === 'admin' || Number(user.sub) === Number(b.owner_id);
  const payments = (await client.query(
    "SELECT * FROM payments WHERE booking_id=$1 AND payment_for IN ('reservation','transient_balance') ORDER BY id DESC",
    [b.id],
  )).rows;
  const room = (await client.query(
    'SELECT r.room_number,r.status,bh.name AS property_name FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1', [b.room_id],
  )).rows[0] || {};
  const paid = payments.filter(p => p.payment_status === 'paid' && (transient || p.payment_for === 'reservation'));
  const paidCents = paid.reduce((sum,p) => sum+cents(p.amount),0);
  const pending = payments.some(p => p.payment_status === 'pending' && (transient || p.payment_for === 'reservation'));
  const deposit = paid.find(p => p.payment_for === 'reservation');
  const refundable = manager || b.reservation_refund_policy === 'refundable' ||
    (transient && (b.property_status !== 'approved' || b.permit_current === false || room.status !== 'available'));
  const retained = refundable ? 0 : transient ? (deposit ? cents(deposit.amount) : 0) : paidCents;
  const refund = paidCents-retained;
  let blocked = !['pending','awaiting_payment','payment_review','confirmed'].includes(b.status)
    ? 'This booking has ended or the stay has started. Use the lease or check-out process when applicable.' : '';
  const moveIn = typeof b.move_in_date === 'string' ? b.move_in_date.slice(0,10) : new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila'}).format(b.move_in_date);
  if (!transient && b.status === 'confirmed' && moveIn <= manilaToday())
    blocked = 'The stay has started. Use the lease lifecycle and payment refund actions.';
  if (!transient && (await client.query(
    "SELECT 1 FROM payments WHERE booking_id=$1 AND payment_for<>'reservation' AND payment_status IN ('pending','paid') LIMIT 1",[b.id],
  )).rowCount) blocked = 'Resolve the rent or deposit payments before cancelling this reservation.';
  const consequence = !paidCents && !pending
    ? 'No payment has been verified or submitted. Cancel immediately; no owner approval is needed. If you already transferred money, submit proof for review after cancellation.'
    : `${refund ? 'The verified refund due will be PHP '+(refund/100).toFixed(2)+'. ' : ''}${retained ? 'The accepted non-refundable reservation payment of PHP '+(retained/100).toFixed(2)+' will be retained. ' : ''}${pending ? 'Submitted payment proof stays under review. The owner must check actual funds and apply your accepted policy. ' : ''}Cancellation does not send or mark money as refunded.`;
  const quote = {
    allowed:!blocked, blocked_reason:blocked, booking_reference:b.booking_reference,
    room_name:/^(room|bedspace)\b/i.test(room.room_number||'') ? room.room_number : 'Room '+room.room_number,
    property_name:room.property_name, move_in_date:moveIn, move_in_time:transient?b.check_in_time:null,
    payment_status:pending?'under_review':paidCents?'verified':'unpaid', paid_cents:paidCents,
    refund_cents:refund, retained_cents:retained, has_pending_payment:pending,
    policy:b.reservation_refund_policy, policy_note:b.reservation_policy_note || '', consequence,
  };
  quote.quote_token = createHash('sha256').update(JSON.stringify({id:String(b.id),status:b.status,state:b.reservation_state,...quote,
    payments:payments.map(p=>[String(p.id),p.payment_status,String(p.amount)]),manager})).digest('hex');
  return {quote,payments};
}
function validate(quote, expected) {
  if (!quote.allowed) throw fail(quote.blocked_reason,409);
  if (expected !== undefined && expected !== quote.quote_token)
    throw fail('Payment or booking details changed. Review the updated cancellation summary before confirming again.',409);
}
module.exports = {preview,validate};

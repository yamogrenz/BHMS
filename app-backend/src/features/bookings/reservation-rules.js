const { cents } = require('../payments/payment-fields');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function settings(body, room = {}) {
  const fee =
    body.reservationFee === undefined
      ? Number(room.reservation_fee_cents || 0)
      : cents(body.reservationFee);
  const policy = body.reservationRefundPolicy ?? room.reservation_refund_policy ?? 'refundable';
  const note = body.reservationPolicyNote ?? room.reservation_policy_note ?? '';
  const hours = Number(body.reservationHoldHours ?? room.reservation_hold_hours ?? 24);
  const rate = cents(body.monthlyRate ?? room.monthly_rate);
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > rate)
    throw fail('The reservation payment must be between zero and one month’s rent.');
  if (
    !['refundable', 'non_refundable'].includes(policy) ||
    typeof note !== 'string' ||
    note.length > 500 ||
    !Number.isInteger(hours) ||
    hours < 1 ||
    hours > 72
  )
    throw fail(
      'Choose a cancellation policy, a payment window of 1–72 hours, and terms up to 500 characters.',
    );
  return { fee, policy, note: note.trim(), hours };
}
function quote(room) {
  return {
    feeCents: Number(room.reservation_fee_cents || 0),
    policy: room.reservation_refund_policy || 'refundable',
    note: room.reservation_policy_note || '',
    holdHours: Number(room.reservation_hold_hours || 24),
  };
}
function accepted(body, room) {
  if (!Number(room.reservation_fee_cents)) return true;
  const current = quote(room),
    provided = body.reservationQuote;
  return (
    body.reservationAccepted === true &&
    provided &&
    Object.keys(current).every((key) => provided[key] === current[key])
  );
}
const creditSelect = `COALESCE((to_jsonb(b)->>'reservation_credit_cents')::bigint,0) AS reservation_credit_cents,to_jsonb(b)->>'reservation_credit_month' AS reservation_credit_month`;
function creditForMonth(row, month) {
  const value = row.reservation_credit_month;
  const date =
    value instanceof Date
      ? new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Manila',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(value)
      : String(value || '');
  return date.slice(0, 7) === month ? Math.max(0, Number(row.reservation_credit_cents || 0)) : 0;
}
module.exports = { settings, quote, accepted, creditSelect, creditForMonth, fail };

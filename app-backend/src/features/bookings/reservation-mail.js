const { enqueue } = require('../auth/auth-mail');
const { sendMail } = require('../auth/owner-onboarding');
const { publicOrigin, validEmail } = require('../invitations/invitation-mail');

// Enqueue on the same connection/transaction as acceptance. The existing durable
// mail worker can only see committed jobs, and retries retain one provider key.
async function queueAcceptance(client, booking) {
  if (booking.status !== 'awaiting_payment' || Number(booking.reservation_fee_cents) <= 0) return;
  const deadline = new Date(booking.reservation_expires_at).toISOString();
  await enqueue(client, 'booking-payment', { bookingId: booking.id, deadline }, deadline);
}

async function deliverAcceptance(client, payload, key) {
  // A cancelled/paid/expired booking, or a replaced deadline, must not generate
  // an outdated payment request when the provider recovers from an outage.
  const booking = (
    await client.query(
      `SELECT b.booking_reference,b.reservation_fee_cents,b.reservation_hold_hours,
        b.reservation_expires_at,b.stay_type,u.email,r.room_number,bh.name AS property_name
       FROM bookings b JOIN users u ON u.id=b.tenant_id
       JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       WHERE b.id=$1 AND b.status='awaiting_payment' AND b.reservation_state='unpaid'
         AND b.reservation_fee_cents>0
         AND date_trunc('milliseconds',b.reservation_expires_at)=$2::timestamptz
         AND b.reservation_expires_at>NOW() AND u.is_active=TRUE AND u.role='tenant'`,
      [payload.bookingId, payload.deadline],
    )
  ).rows[0];
  if (!booking) return true;
  const origin = publicOrigin();
  if (!origin || !validEmail(booking.email)) return false;
  const clean = (value) =>
    String(value || '')
      .replace(/[\r\n]/g, ' ')
      .slice(0, 200);
  const roomNumber = clean(booking.room_number);
  const room = /^room\b/i.test(roomNumber) ? roomNumber : 'Room ' + roomNumber;
  const property = clean(booking.property_name);
  const amount = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    currencyDisplay: 'code',
  }).format(Number(booking.reservation_fee_cents) / 100);
  const deadline = new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(booking.reservation_expires_at));
  const hours = Number(booking.reservation_hold_hours);
  return sendMail(
    booking.email,
    `Booking accepted - reservation payment required for ${room}`,
    `Your owner has accepted your booking request for ${room} at ${property}.

Booking reference: ${clean(booking.booking_reference)}
Reservation payment: ${amount}
Payment window: ${hours} ${hours === 1 ? 'hour' : 'hours'} after acceptance${booking.stay_type === 'transient' ? ', or before move-in if sooner' : ''}.
Submit payment proof by: ${deadline} (Philippine time, UTC+8).

Open My bookings to review the owner's receiving details, pay the reservation amount, and submit your payment proof before the deadline:
${origin}/dashboard?tab=bookings

Your reservation is awaiting payment. It becomes confirmed after the owner verifies your payment. The reservation payment is credited toward ${booking.stay_type === 'transient' ? 'your stay total' : 'your first rent bill'}.

If no payment proof is submitted before the deadline, the unpaid reservation expires and the ${booking.stay_type === 'transient' ? 'room' : 'spot'} is released. Always check My bookings for the latest status before paying.`,
    key,
  );
}

module.exports = { queueAcceptance, deliverAcceptance };

const receiving=require('../payments/receiving-accounts');
const { cents } = require('../payments/payment-fields');
const { validDate } = require('../leases/lease-billing');
const { manilaToday } = require('../payments/rent-reminders');
const {listedSql:eligibleSql} = require('../properties/permit-compliance');
const { paymentWindow, deadlineSql } = require('./transient-payment-window');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const day = (value) =>
  typeof value === 'string'
    ? value.slice(0, 10)
    : new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const money = (value) => (Number(value) / 100).toFixed(2);
const audit = (...args) => require('./reservation-payments').audit(...args);
function nights(start, end) {
  if (!validDate(start) || !validDate(end))
    throw fail('Choose valid check-in and check-out dates.');
  const count = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (!Number.isInteger(count) || count < 1 || count > 365)
    throw fail('Choose a stay from 1 to 365 nights.');
  return count;
}
function roomSettings(body, room = {}) {
  const rate =
    body.nightlyRate === undefined ? Number(room.nightly_rate_cents) : cents(body.nightlyRate);
  if (!Number.isSafeInteger(rate) || rate < 1)
    throw fail('Enter a daily price greater than zero.');
  const capacity = Number(body.capacity ?? room.capacity ?? 1);
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100)
    throw fail('Maximum guests must be a whole number from 1 to 100.');
  const policy = body.reservationRefundPolicy ?? room.reservation_refund_policy ?? 'refundable',
    note = body.reservationPolicyNote ?? room.reservation_policy_note ?? '';
  if (
    !['refundable', 'non_refundable'].includes(policy) ||
    typeof note !== 'string' ||
    note.length > 500
  )
    throw fail('Choose a cancellation policy and keep its details within 500 characters.');
  return {
    rate,
    capacity,
    policy,
    note: note.trim(),
    hours: paymentWindow(body.reservationHoldHours ?? (room.room_type === 'transient' ? room.reservation_hold_hours : undefined) ?? 4),
    checkIn: String(room.check_in_time || '14:00').slice(0, 5),
    checkOut: String(room.check_out_time || '12:00').slice(0, 5),
  };
}
async function available(
  client,
  roomId,
  start,
  end,
  exclude = 0,
  startTime = '00:00',
  endTime = '00:00',
) {
  const result = await client.query(
    `SELECT NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room_id=$1 AND b.id<>$4 AND (b.move_in_date+CASE WHEN b.stay_type='transient' THEN COALESCE(b.check_in_time,'00:00'::time) ELSE '00:00'::time END)<($3::date+$6::time) AND (COALESCE(b.move_out_date,'infinity')+CASE WHEN b.stay_type='transient' THEN COALESCE(b.check_out_time,'00:00'::time) ELSE '00:00'::time END)>($2::date+$5::time) AND (b.status IN ('confirmed','checked_in','payment_review') OR b.status='awaiting_payment' AND b.reservation_expires_at>NOW())) AND NOT EXISTS(SELECT 1 FROM leases l WHERE l.room_id=$1 AND l.status IN ('active','pending_verification') AND l.start_date::timestamp<($3::date+$6::time) AND COALESCE(l.end_date,'infinity')::timestamp>($2::date+$5::time)) AS available`,
    [roomId, start, end, exclude, startTime, endTime],
  );
  return result.rows[0]?.available === true;
}
async function create(req, res, db) {
  let client;
  try {
    const body = req.body,
      stay = require('./transient-schedule').schedule(
        body.moveInDate,
        body.arrivalTime,
        body.stayDays,
      ),
      start = stay.start,
      end = stay.end,
      count = stay.days,
      guests = Number(body.numberOfOccupants);
    if (
      start < manilaToday() ||
      !Number.isSafeInteger(guests) ||
      guests < 1 ||
      body.houseRulesAccepted !== true ||
      body.reservationAccepted !== true
    )
      throw fail(
        'Choose a current or future stay, valid guests, and accept the house rules and reservation policy.',
      );
    if (body.moveOutDate !== undefined && body.moveOutDate !== end)
      throw fail(
        'Departure is calculated from your arrival and number of days. Refresh the stay details.',
      );
    client = await db.connect();
    await client.query('BEGIN');
    const room = (
      await client.query(
        `SELECT r.*,bh.status AS property_status,${eligibleSql()} AS permit_current FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1 FOR UPDATE OF r,bh`,
        [body.roomId],
      )
    ).rows[0];
    if (
      !room ||
      room.is_public === false ||
      room.room_type !== 'transient' ||
      room.status !== 'available' ||
      room.property_status !== 'approved' ||
      room.permit_current === false
    )
      throw fail('This room is unavailable.', 409);
    const settings = roomSettings({}, room);
    if (guests > settings.capacity) throw fail('Guest count exceeds this room’s capacity.');
    const quote = body.reservationQuote;
    if (
      !quote ||
      quote.feeCents !== settings.rate ||
      quote.policy !== settings.policy ||
      quote.note !== settings.note ||
      quote.holdHours !== settings.hours ||
      Number(body.nightlyRateCents) !== settings.rate
    )
      throw fail(
        'The daily price or cancellation policy changed. Review the current quote again.',
        409,
      );
    if (!(await available(client, room.id, start, end, 0, stay.time, stay.time)))
      throw fail('This room is already reserved for those dates. Choose another stay.', 409);
    if (
      (
        await client.query(
          `SELECT 1 FROM bookings WHERE room_id=$1 AND tenant_id=$2 AND status='pending' AND (move_in_date+COALESCE(check_in_time,'00:00'::time))<($4::date+$5::time) AND (move_out_date+COALESCE(check_out_time,'00:00'::time))>($3::date+$5::time)`,
          [room.id, req.user.sub, start, end,stay.time],
        )
      ).rowCount
    )
      throw fail('You already have a request for these dates.', 409);
    const total = settings.rate * count;
    if (!Number.isSafeInteger(total) || total > 999999999999)
      throw fail('The stay total exceeds the supported amount.');
    const result = (
      await client.query(
        `INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,number_of_occupants,primary_purpose,house_rules_accepted,monthly_rate,deposit_amount,deposit_months,notes,stay_type,nightly_rate_cents,stay_nights,stay_total_cents,check_in_time,check_out_time,reservation_fee_cents,reservation_refund_policy,reservation_policy_note,reservation_hold_hours,reservation_terms_accepted_at,reservation_state,tenant_scheduled) VALUES($1,$2,$3,$4,$5,$6,'other',TRUE,0,0,0,$7,'transient',$8,$9,$10,$11,$12,$8,$13,$14,$15,NOW(),'requested',TRUE) RETURNING *`,
        [
          'BK-' + require('node:crypto').randomBytes(12).toString('hex').toUpperCase(),
          room.id,
          req.user.sub,
          start,
          end,
          guests,
          typeof body.notes === 'string' ? body.notes.slice(0, 3000) : '',
          settings.rate,
          count,
          total,
          stay.time,
          stay.time,
          settings.policy,
          settings.note,
          settings.hours,
        ],
      )
    ).rows[0];
    await audit(
      client,
      result.id,
      req.user.sub,
      'terms_accepted',
      'Whole-room transient stay; reservation deposit credited toward the stay.',
    );
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Could not request this stay. No changes were saved.',
    });
  } finally {
    client?.release();
  }
}
async function accept(client, b, user) {
  if (
    b.status !== 'pending' ||
    require('./transient-schedule').timestamp(b.move_in_date, b.check_in_time) <= Date.now()
  )
    throw fail('This stay can no longer be accepted. Refresh the request.', 409);
  const inventory = (
    await client.query(
      `SELECT r.status,r.capacity,bh.status AS property_status,${eligibleSql()} AS permit_current FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1`,
      [b.room_id],
    )
  ).rows[0];
  if (
    !inventory ||
    inventory.status !== 'available' ||
    inventory.property_status !== 'approved' ||
    !inventory.permit_current
  )
    throw fail('Choose an available room in a property with a current verified permit.', 409);
  if (Number(b.number_of_occupants) > Number(inventory.capacity))
    throw fail(
      'This request exceeds the current maximum guests. Keep it pending or request different dates or guests.',
      409,
    );
  if (
    !(await available(
      client,
      b.room_id,
      day(b.move_in_date),
      day(b.move_out_date),
      b.id,
      b.check_in_time,
      b.check_out_time,
    ))
  )
    throw fail('These dates are already reserved. This request remains pending.', 409);
  const house = (
    await client.query(
      `SELECT ${receiving.select('boarding_houses')} FROM boarding_houses WHERE id=(SELECT boarding_house_id FROM rooms WHERE id=$1) FOR UPDATE`,
      [b.room_id],
    )
  ).rows[0];
  const result = (
    await client.query(
      `UPDATE bookings SET status='awaiting_payment',reservation_state='unpaid',reservation_expires_at=${deadlineSql},reservation_account_name=$2,reservation_account_number=$3,reservation_receiving_accounts=$4::jsonb,updated_at=NOW() WHERE id=$1 AND status='pending' AND (move_in_date+check_in_time) AT TIME ZONE 'Asia/Manila'>NOW() RETURNING *`,
      [b.id, house.gcash_account_name, house.gcash_number, JSON.stringify(receiving.config(house))],
    )
  ).rows[0];
  if (!result) throw fail('This request changed.', 409);
  await audit(
    client,
    b.id,
    user.sub,
    'accepted',
    `Whole room held. Submit payment proof within ${b.reservation_hold_hours} hours after acceptance or before move-in, whichever comes first. Deadline: ${new Date(result.reservation_expires_at).toISOString()}.`,
  );
  await require('./reservation-mail').queueAcceptance(client, result);
  return result;
}
async function totals(client, b) {
  const payments = (
    await client.query(
      "SELECT * FROM payments WHERE booking_id=$1 AND payment_for IN ('reservation','transient_balance') ORDER BY id DESC",
      [b.id],
    )
  ).rows;
  const paid = payments
    .filter((p) => p.payment_status === 'paid')
    .reduce((sum, p) => sum + cents(p.amount), 0);
  return {
    payments,
    paid_cents: paid,
    balance_cents: ['cancelled', 'expired', 'rejected'].includes(b.status)
      ? 0
      : Math.max(0, Number(b.stay_total_cents) - paid),
    refund_due_cents: Number(b.transient_refund_cents || 0),
  };
}
async function confirmDeposit(client, b, p, user) {
  const late = !['awaiting_payment', 'payment_review'].includes(b.status);
  await client.query(
    "UPDATE payments SET payment_status='paid',reviewed_by=$2,reviewed_at=NOW(),paid_at=NOW() WHERE id=$1 AND payment_status='pending'",
    [p.id, user.sub],
  );
  const room = (await client.query('SELECT status FROM rooms WHERE id=$1', [b.room_id])).rows[0];
  // A genuine deposit submitted before the guest cancelled still follows the
  // accepted policy. Expired holds and owner/unavailable-room cancellations
  // always require a full refund.
  const guestCancelled =
    b.status === 'cancelled' &&
    b.reservation_refund_policy === 'non_refundable' &&
    b.property_status === 'approved' &&
    b.permit_current !== false &&
    room?.status === 'available' &&
    day(b.move_in_date) >= manilaToday() &&
    (
      await client.query(
        "SELECT 1 FROM reservation_audit_events WHERE booking_id=$1 AND action='cancelled_by_tenant' LIMIT 1",
        [b.id],
      )
    ).rowCount > 0;
  if (guestCancelled) {
    await client.query(
      "UPDATE bookings SET transient_forfeit_cents=transient_forfeit_cents+$2,reservation_state=CASE WHEN transient_refund_cents>0 THEN 'refund_required' ELSE 'forfeited' END,updated_at=NOW() WHERE id=$1",
      [b.id, cents(p.amount)],
    );
    await audit(
      client,
      b.id,
      user.sub,
      'forfeited',
      'Verified reservation deposit follows the accepted guest cancellation policy.',
      p.id,
    );
    return;
  }
  if (
    late ||
    b.property_status !== 'approved' ||
    b.permit_current === false ||
    room?.status !== 'available' ||
    (b.tenant_scheduled
      ? require('./transient-schedule').timestamp(b.move_out_date, b.check_out_time) <= Date.now()
      : day(b.move_in_date) < manilaToday()) ||
    !(await available(
      client,
      b.room_id,
      day(b.move_in_date),
      day(b.move_out_date),
      b.id,
      b.check_in_time,
      b.check_out_time,
    ))
  ) {
    await client.query(
      "UPDATE bookings SET status=CASE WHEN status IN ('expired','cancelled','rejected') THEN status ELSE 'cancelled' END,reservation_state='refund_required',transient_refund_cents=transient_refund_cents+$2,updated_at=NOW() WHERE id=$1",
      [b.id, cents(p.amount)],
    );
    await audit(
      client,
      b.id,
      user.sub,
      'refund_required',
      'Stay unavailable or deposit received after expiry. Return the deposit in full.',
      p.id,
    );
    return;
  }
  await client.query(
    "UPDATE bookings SET status='confirmed',reservation_state='paid',reservation_credit_cents=reservation_fee_cents,reservation_credit_month=NULL,updated_at=NOW() WHERE id=$1",
    [b.id],
  );
  await audit(
    client,
    b.id,
    user.sub,
    'stay_deposit_paid',
    'Reservation deposit verified and credited toward the stay total. No monthly lease or bill is created.',
    p.id,
  );
}
async function cancel(client, b, user, note) {
  const manager = user.role === 'admin' || Number(user.sub) === Number(b.owner_id);
  if (!['pending', 'awaiting_payment', 'payment_review', 'confirmed'].includes(b.status))
    throw fail('Only a stay that has not checked in can be cancelled.', 409);
  const summary = await totals(client, b),
    deposit = summary.payments.find(
      (p) => p.payment_for === 'reservation' && p.payment_status === 'paid',
    );
  const room = (await client.query('SELECT status FROM rooms WHERE id=$1', [b.room_id])).rows[0];
  const forfeit =
    !manager &&
    b.property_status === 'approved' &&
    b.permit_current !== false &&
    room?.status === 'available' &&
    b.reservation_refund_policy === 'non_refundable' &&
    deposit
      ? cents(deposit.amount)
      : 0;
  const refund = summary.paid_cents - forfeit,
    pending = summary.payments.some((p) => p.payment_status === 'pending');
  await client.query(
    "UPDATE bookings SET status='cancelled',reservation_state=$2,reservation_credit_cents=0,transient_refund_cents=$3,transient_forfeit_cents=$4,updated_at=NOW() WHERE id=$1",
    [
      b.id,
      refund ? 'refund_required' : pending ? 'refund_review' : forfeit ? 'forfeited' : 'cancelled',
      refund,
      forfeit,
    ],
  );
  await audit(
    client,
    b.id,
    user.sub,
    manager ? 'cancelled_by_owner' : 'cancelled_by_tenant',
    note + (refund ? ' · Refund due: PHP ' + money(refund) : ''),
  );
}
module.exports = {
  nights,
  roomSettings,
  available,
  create,
  accept,
  totals,
  confirmDeposit,
  cancel,
  fail,
  day,
  money,
};

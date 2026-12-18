const receiving=require('../payments/receiving-accounts');
const { fail } = require('./reservation-rules');
const { firstRentDueDate } = require('../leases/rent-schedule');
const { manilaToday } = require('../payments/rent-reminders');
async function audit(client, booking, actor, action, note = '', payment = null) {
  const event = (
    await client.query(
      'INSERT INTO reservation_audit_events(booking_id,payment_id,actor_id,action,note) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [booking, payment, actor || null, action, note],
    )
  ).rows[0];
  const messages = {
    stay_deposit_paid: 'Stay deposit verified. Your reservation is confirmed; the deposit reduces your stay balance.',
    balance_receipt_submitted: 'Stay balance receipt submitted for verification.',
    balance_paid: 'Stay balance verified. Open booking details for your payment status.',
    balance_receipt_declined: 'Stay balance receipt declined. Open booking details for the reason.',
    checked_in: 'Check-in confirmed. Enjoy your stay.',
    completed: 'Your stay is completed.',
    accepted: 'Reservation accepted. Submit payment proof before the deadline.',
    receipt_submitted: 'Reservation receipt submitted for verification.',
    late_receipt: 'Late reservation payment needs refund review.',
    expired: 'Unpaid reservation expired. The spot is no longer held.',
    paid: 'Reservation payment verified. Booking confirmed; first rent credited.',
    receipt_declined: 'Reservation receipt declined. Open booking details for the reason.',
    refund_required: 'Full reservation refund required.',
    refunded: 'Full reservation refund recorded.',
    cancelled_by_owner: 'Owner cancelled the reservation. Open booking details for refund status.',
    cancelled_by_tenant:
      'Tenant cancelled the reservation. The accepted cancellation policy applies.',
  };
  if (messages[action])
    await client.query(
      `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
    SELECT recipients.id,$2,'booking',b.id,$3,jsonb_build_object('type','booking','recordId',b.id) FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id CROSS JOIN LATERAL (SELECT b.tenant_id AS id UNION SELECT bh.owner_id AS id) recipients WHERE b.id=$1 AND ($4::bigint IS NULL OR recipients.id<>$4) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
      [booking, 'reservation:' + event.id, messages[action], actor || null],
    );
}
async function lock(client, id, user, grant = null) {
  const room = (
    await client.query(
      `SELECT r.id,r.room_number FROM rooms r JOIN bookings b ON b.room_id=r.id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND ${grant ? 'bh.id=$2' : "(b.tenant_id=$2 OR bh.owner_id=$2 OR $3='admin')"} FOR UPDATE OF r,bh`,
      grant ? [id, grant.id] : [id, user.sub, user.role],
    )
  ).rows[0];
  if (!room) throw fail('Booking not found in your account.', 404);
  const booking = (
    await client.query(
      `SELECT b.*,bh.owner_id,bh.status AS property_status,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,to_char(b.move_in_date,'YYYY-MM-DD') AS move_in_date FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 FOR UPDATE OF b`,
      [id],
    )
  ).rows[0];
  if (Number(booking.room_id) !== Number(room.id))
    throw fail('The booking changed. Refresh before continuing.', 409);
  if (!Number(booking.reservation_fee_cents))
    throw fail('This booking does not require a reservation payment.', 409);
  if (grant) booking.room_number = room.room_number;
  return booking;
}
async function expireLocked(client, b) {
  if (b.status !== 'awaiting_payment' || new Date(b.reservation_expires_at).getTime() > Date.now())
    return false;
  await client.query(
    "UPDATE bookings SET status='expired',reservation_state='expired',updated_at=NOW() WHERE id=$1 AND status='awaiting_payment'",
    [b.id],
  );
  await audit(client, b.id, null, 'expired', 'The unpaid reservation payment deadline passed.');
  b.status = 'expired';
  b.reservation_state = 'expired';
  return true;
}
async function acceptLocked(client, b, actor, schedule) {
  const moveIn =
    typeof b.move_in_date === 'string'
      ? b.move_in_date.slice(0, 10)
      : new Date(b.move_in_date).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  if (moveIn <= manilaToday())
    throw fail('Choose a future move-in date before accepting a paid reservation.', 409);
  const account=(await client.query(`SELECT ${receiving.select()} FROM boarding_houses bh JOIN rooms r ON r.boarding_house_id=bh.id WHERE r.id=$1 FOR UPDATE OF bh`,[b.room_id])).rows[0];
  const row = (
    await client.query(
      `UPDATE bookings SET status='awaiting_payment',reservation_state='unpaid',reservation_expires_at=NOW()+reservation_hold_hours*INTERVAL '1 hour',
       reservation_account_name=$2,reservation_account_number=$3,reservation_receiving_accounts=$4::jsonb,
       lease_due_timing=$5,lease_due_date=$6,updated_at=NOW() WHERE id=$1 AND status='pending'
       RETURNING *,to_char(move_in_date,'YYYY-MM-DD') AS move_in_date,to_char(move_out_date,'YYYY-MM-DD') AS move_out_date,
       lease_due_timing AS rent_due_timing,to_char(lease_due_date,'YYYY-MM-DD') AS rent_due_date`,
      [b.id, account.gcash_account_name || null, account.gcash_number || null, JSON.stringify(receiving.config(account)), schedule.timing, schedule.date],
    )
  ).rows[0];
  if (!row) throw fail('This booking changed. Refresh before accepting.', 409);
  if (b.property_status !== 'approved')
    throw fail('The property must be approved before accepting reservations.', 409);
  await audit(client, b.id, actor, 'accepted', 'One spot is held until the payment deadline.');
  await require('./reservation-mail').queueAcceptance(client, row);
  return row;
}
async function confirmLocked(client, b, payment, user) {
  if(b.stay_type==='transient')return require('./transient-stays').confirmDeposit(client,b,payment,user);
  const late =
    ['expired', 'cancelled', 'rejected'].includes(b.status) ||
    b.reservation_state === 'refund_review';
  await client.query(
    "UPDATE payments SET payment_status='paid',reviewed_by=$2,reviewed_at=NOW(),paid_at=NOW() WHERE id=$1 AND payment_status='pending'",
    [payment.id, user.sub],
  );
  if (late) {
    const tenantCancelled =
      b.status === 'cancelled' &&
      b.property_status === 'approved' &&
      b.reservation_refund_policy === 'non_refundable' &&
      (
        await client.query(
          "SELECT 1 FROM reservation_audit_events WHERE booking_id=$1 AND action='cancelled_by_tenant' AND (created_at AT TIME ZONE 'Asia/Manila')::date<$2::date LIMIT 1",
          [b.id, b.move_in_date],
        )
      ).rowCount > 0;
    await client.query('UPDATE bookings SET reservation_state=$2,updated_at=NOW() WHERE id=$1', [
      b.id,
      tenantCancelled ? 'forfeited' : 'refund_required',
    ]);
    await audit(
      client,
      b.id,
      user.sub,
      tenantCancelled ? 'forfeited' : 'refund_required',
      tenantCancelled
        ? 'Verified funds follow the accepted non-refundable tenant cancellation policy.'
        : 'Payment received after the reservation ended. Full refund required.',
      payment.id,
    );
    return;
  }
  if (b.status !== 'payment_review' && b.status !== 'awaiting_payment')
    throw fail('The booking is no longer awaiting this payment.', 409);
  const inventory = (
    await client.query('SELECT capacity,status FROM rooms WHERE id=$1', [b.room_id])
  ).rows[0];
  const { occupancyJoin, occupancyFields } = require('../rooms/room-occupancy');
  const available = (
    await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`, [
      b.room_id,
    ])
  ).rows[0];
  // The current reservation itself holds one spot; no inventory may be consumed twice.
  const reserved = await require('../rooms/unleased-reservations')(
    client,
    b.room_id,
    b.move_in_date,
    b.move_out_date,
  );
  if (
    !inventory ||
    inventory.status !== 'available' ||
    b.property_status !== 'approved' ||
    b.move_in_date < manilaToday() ||
    reserved === null ||
    Number(available.leased_occupants) + Number(available.held_occupants) + reserved >
      Number(inventory.capacity)
  ) {
    await client.query(
      "UPDATE bookings SET status='cancelled',reservation_state='refund_required',updated_at=NOW() WHERE id=$1",
      [b.id],
    );
    await audit(
      client,
      b.id,
      user.sub,
      'refund_required',
      'The spot is unavailable. A full refund is required.',
      payment.id,
    );
    return;
  }
  await client.query(
    "UPDATE bookings SET status='confirmed',reservation_state='paid',reservation_credit_cents=reservation_fee_cents,updated_at=NOW() WHERE id=$1",
    [b.id],
  );
  const lease = (
    await client.query(
      `INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,rent_due_timing,rent_due_date)
       SELECT id,tenant_id,$2,room_id,move_in_date,move_out_date,monthly_rate,COALESCE(lease_due_timing,'lease_start'),lease_due_date
       FROM bookings WHERE id=$1 ON CONFLICT(booking_id) DO NOTHING
       RETURNING *,to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(rent_due_date,'YYYY-MM-DD') AS rent_due_date`,
      [b.id, b.owner_id],
    )
  ).rows[0];
  if (!lease)
    throw fail('A lease already exists for this booking. Review it before continuing.', 409);
  const first = firstRentDueDate(lease);
  if (!first) throw fail('The first rent date could not be calculated.', 409);
  // The lease now owns the schedule. A later early move-out must not be
  // constrained by the temporary first due date on the payment hold.
  await client.query(`UPDATE bookings SET reservation_credit_month=$2::date,
    lease_due_timing=NULL,lease_due_date=NULL WHERE id=$1`, [
    b.id,
    first.slice(0, 7) + '-01',
  ]);
  await audit(
    client,
    b.id,
    user.sub,
    'paid',
    'Reservation payment credited to the first rent bill.',
    payment.id,
  );
}
async function cancelLocked(client, b, user, note) {
  if(b.stay_type==='transient')return require('./transient-stays').cancel(client,b,user,note);
  if (!['pending', 'awaiting_payment', 'payment_review', 'confirmed'].includes(b.status))
    throw fail('This booking cannot be cancelled again.', 409);
  const owner = user.role === 'admin' || Number(user.sub) === Number(b.owner_id);
  if (b.status === 'confirmed' && b.move_in_date <= manilaToday())
    throw fail('The stay has started. Use the lease lifecycle and payment refund actions.', 409);
  const linked = (
    await client.query(
      "SELECT 1 FROM payments WHERE booking_id=$1 AND payment_for<>'reservation' AND payment_status IN ('pending','paid') LIMIT 1",
      [b.id],
    )
  ).rowCount;
  if (linked)
    throw fail('Resolve the rent or deposit payments before cancelling this reservation.', 409);
  const payments = (
    await client.query(
      "SELECT * FROM payments WHERE booking_id=$1 AND payment_for='reservation' AND payment_status IN ('paid','pending') FOR UPDATE",
      [b.id],
    )
  ).rows;
  const paid = payments.find((p) => p.payment_status === 'paid'),
    pending = payments.find((p) => p.payment_status === 'pending');
  const refund = !!paid && (owner || b.reservation_refund_policy === 'refundable');
  const state = refund
    ? 'refund_required'
    : paid
      ? 'forfeited'
      : pending
        ? 'refund_review'
        : 'cancelled';
  await client.query(
    "UPDATE bookings SET status='cancelled',reservation_state=$2,reservation_credit_cents=0,updated_at=NOW() WHERE id=$1",
    [b.id, state],
  );
  await client.query(
    "UPDATE leases SET status='cancelled' WHERE booking_id=$1 AND status IN ('active','pending_verification')",
    [b.id],
  );
  await audit(
    client,
    b.id,
    user.sub,
    owner ? 'cancelled_by_owner' : 'cancelled_by_tenant',
    note +
      (refund
        ? ' · Full refund required.'
        : state === 'forfeited'
          ? ' · Tenant cancellation: accepted non-refundable policy applies.'
          : ''),
    paid?.id || pending?.id,
  );
}
async function tick(db) {
  // The unique notification key makes retries and concurrent workers idempotent.
  // A receipt immediately stops reminders; short holds get one on the next tick.
  await db.query(`INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
    SELECT b.tenant_id,'reservation-payment-due:'||b.id||':'||EXTRACT(EPOCH FROM b.reservation_expires_at)::text,
      'booking',b.id,'Reservation payment reminder · '||b.booking_reference||'. Submit payment proof by '||
      to_char(b.reservation_expires_at AT TIME ZONE 'Asia/Manila','Mon DD, YYYY HH12:MI AM')||
      ' (Philippine time). Unpaid reservations expire automatically.',jsonb_build_object('type','booking','recordId',b.id)
    FROM bookings b JOIN users u ON u.id=b.tenant_id AND u.is_active=TRUE
    WHERE b.stay_type='transient' AND b.status='awaiting_payment' AND b.reservation_state='unpaid'
      AND b.reservation_expires_at>NOW() AND b.reservation_expires_at<=NOW()+INTERVAL '1 hour'
      AND NOT EXISTS(SELECT 1 FROM account_notifications n WHERE n.recipient_id=b.tenant_id
        AND n.event_key='reservation-payment-due:'||b.id||':'||EXTRACT(EPOCH FROM b.reservation_expires_at)::text)
    ORDER BY b.reservation_expires_at,b.id LIMIT 100 ON CONFLICT(recipient_id,event_key) DO NOTHING`);
  const ids = (
    await db.query(
      "SELECT id FROM bookings WHERE (status='awaiting_payment' AND reservation_expires_at<=NOW()) OR (reservation_state IN ('under_review','refund_review') AND reservation_review_due_at<=NOW() AND NOT reservation_escalated) ORDER BY id LIMIT 100",
    )
  ).rows;
  for (const row of ids) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const room = (
        await client.query(
          'SELECT r.id FROM rooms r JOIN bookings b ON b.room_id=r.id WHERE b.id=$1 FOR UPDATE OF r',
          [row.id],
        )
      ).rows[0];
      if (!room) {
        await client.query('ROLLBACK');
        continue;
      }
      const b = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [row.id]))
        .rows[0];
      await expireLocked(client, b);
      if (
        ['under_review', 'refund_review'].includes(b.reservation_state) &&
        !b.reservation_escalated &&
        new Date(b.reservation_review_due_at).getTime() <= Date.now()
      ) {
        const key = require('node:crypto').randomUUID();
        const ticket = (
          await client.query(
            `INSERT INTO support_tickets(requester_id,client_request_id,subject,category,related_type,related_id,related_label) VALUES($1,$2,$3,'payments','booking',$4,$5) RETURNING id`,
            [b.tenant_id, key, 'Reservation payment review overdue', b.id, b.booking_reference],
          )
        ).rows[0];
        await client.query(
          `INSERT INTO support_messages(ticket_id,sender_id,sender_role,client_request_id,body) VALUES($1,$2,'tenant',$3,$4)`,
          [
            ticket.id,
            b.tenant_id,
            key,
            'The '+(b.stay_type==='transient'?'2':'24')+'-hour review deadline for reservation ' +
              b.booking_reference +
              ' has passed. ' +
              (b.status === 'payment_review'
                ? 'The spot remains held until the payment is reviewed.'
                : 'The ended reservation needs a refund review; no spot is held.'),
          ],
        );
        await client.query(
          `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target) SELECT id,$1,'support',$2,$3,$4::jsonb FROM users WHERE is_active=TRUE AND (role='admin' OR id=$5) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
          [
            'reservation-overdue:' + b.id,
            ticket.id,
            'Reservation payment review overdue · ' + b.booking_reference,
            JSON.stringify({ type: 'support', recordId: Number(ticket.id) }),
            b.tenant_id,
          ],
        );
        await client.query('UPDATE bookings SET reservation_escalated=TRUE WHERE id=$1', [b.id]);
        await audit(
          client,
          b.id,
          null,
          'escalated',
          'Review deadline passed; Support request created.',
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      void require('../../shared/system-logger').error('reservation_worker_failed');
    } finally {
      client.release();
    }
  }
}
function start(db) {
  let running = false;
  const work = async () => {
    if (running) return;
    running = true;
    try {
      await tick(db);
    } catch (error) {
      void require('../../shared/system-logger').error('reservation_worker_failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(work, 60000);
  timer.unref();
  void work();
  return () => clearInterval(timer);
}
module.exports = {
  lock,
  expireLocked,
  acceptLocked,
  confirmLocked,
  cancelLocked,
  audit,
  tick,
  start,
};

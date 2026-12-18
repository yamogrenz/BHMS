const receiving=require('../payments/receiving-accounts');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('../payments/payment-fields');
const { validReceipt } = require('../payments/receipt-image');
const { validDataImage, normalizeImage } = require('../images/image-processing');
const { fail } = require('./reservation-rules');
const lifecycle = require('./reservation-payments');
const { deadlineSql } = require('./transient-payment-window');
const router = express.Router();
const management = require('../property-team/full-management');
router.use(authenticateToken);
const owner = (b, u) =>
  u.role === 'admin' || (u.role === 'owner' && Number(b.owner_id) === Number(u.sub));
async function transact(work, res, next) {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    res.json(result || { saved: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
}
router.use('/:id/reservation', (req, res, next) =>
  positiveId(req.params.id) ? next() : next(fail('Choose a valid booking.')),
);
router.get('/:id/reservation/cancellation', async (req,res,next) => {
  res.set('Cache-Control','no-store');
  await transact(async client => {
    const b=await lifecycle.lock(client,req.params.id,req.user);
    return (await require('./cancellation-preview').preview(client,b,req.user)).quote;
  },res,next);
});
router.get('/:id/reservation', async (req, res, next) => {
  try {
    const b = (
      await db.query(
        `SELECT b.*,bh.owner_id,r.room_number,bh.name AS boarding_house_name,to_char(b.move_in_date,'YYYY-MM-DD') AS move_in_date FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND (b.tenant_id=$2 OR bh.owner_id=$2 OR $3='admin')`,
        [req.params.id, req.user.sub, req.user.role],
      )
    ).rows[0];
    if (!b) throw fail('Booking not found.', 404);
    const stay=b.stay_type==='transient'?await require('./transient-stays').totals(db,b):null;
    const payments = (
      await db.query(
        "SELECT id,to_jsonb(payments)->>'public_reference' AS public_reference,amount,payment_status,payment_method,reference_number,proof_image,review_note,created_at,reviewed_at FROM payments WHERE booking_id=$1 AND payment_for='reservation' ORDER BY id DESC",
        [b.id],
      )
    ).rows;
    const history = (
      await db.query(
        'SELECT action,note,created_at FROM reservation_audit_events WHERE booking_id=$1 ORDER BY id DESC',
        [b.id],
      )
    ).rows;
    res.set('Cache-Control', 'no-store').json({
      ...b,
      ...(stay?{paid_cents:stay.paid_cents,balance_cents:stay.balance_cents,refund_due_cents:stay.refund_due_cents}:{}),
      payments,
      history,
      can_manage: owner(b, req.user),
      review_overdue:
        b.status === 'payment_review' &&
        new Date(b.reservation_review_due_at).getTime() <= Date.now(),
    });
  } catch (error) {
    next(error);
  }
});
router.post('/:id/reservation/receipt', async (req, res, next) => {
  if (req.user.role !== 'tenant')
    return next(fail('Only the booking tenant can submit this receipt.', 403));
  const body = req.body || {},
    reference = String(body.referenceNumber || '')
      .replace(/[\s-]/g, '')
      .toUpperCase();
  if (
    !['gcash', 'bank_transfer', 'cash'].includes(body.paymentMethod) ||
    !/^([A-Z0-9]{6,100})?$/.test(reference) ||
    !validReceipt(body.proofImage) ||
    !(await validDataImage(body.proofImage))
  )
    return next(
      fail(
        'Choose a payment method and a valid receipt photo up to 5 MB. References are optional (6–100 letters or digits).',
      ),
    );
  const proof =
    'data:image/webp;base64,' +
    (await normalizeImage(Buffer.from(body.proofImage.split(',')[1], 'base64'))).toString('base64');
  await transact(
    async (client) => {
      const b = await lifecycle.lock(client, req.params.id, req.user);
      if (Number(b.tenant_id) !== Number(req.user.sub)) throw fail('Not your booking.', 403);
      await lifecycle.expireLocked(client, b);
      if (!['awaiting_payment', 'expired', 'cancelled'].includes(b.status) || (b.status==='cancelled' && !b.reservation_expires_at))
        throw fail('A receipt is already under review or this booking is no longer payable.', 409);
      if (cents(body.amount) !== Number(b.reservation_fee_cents))
        throw fail('The amount must match the agreed reservation payment.', 409);
      const existing = (
        await client.query(
          "SELECT id FROM payments WHERE booking_id=$1 AND payment_for='reservation' AND payment_status IN ('pending','paid')",
          [b.id],
        )
      ).rows[0];
      if (existing)
        throw fail(
          'A reservation payment or receipt already exists. Refresh before sending another.',
          409,
        );
      const late = ['expired','cancelled'].includes(b.status);
      const payment = (
        await client.query(
          `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,payment_status,submitted_by_role,proof_image,gcash_account_name,gcash_number) VALUES($1,$2,'reservation',$3,$4,'pending','tenant',$5,$6,$7) RETURNING id`,
          [
            b.id,
            (Number(b.reservation_fee_cents) / 100).toFixed(2),
            body.paymentMethod,
            reference || null,
            proof,
            b.reservation_account_name,
            b.reservation_account_number,
          ],
        )
      ).rows[0];
      await receiving.capture(client,payment);
      await client.query(
        "UPDATE bookings SET status=$2,reservation_state=$3,reservation_review_due_at=NOW()+CASE WHEN to_jsonb(bookings)->>'stay_type'='transient' THEN INTERVAL '2 hours' ELSE INTERVAL '24 hours' END,reservation_escalated=FALSE,updated_at=NOW() WHERE id=$1",
        [b.id, late ? b.status : 'payment_review', late ? 'refund_review' : 'under_review'],
      );
      await lifecycle.audit(
        client,
        b.id,
        req.user.sub,
        late ? 'late_receipt' : 'receipt_submitted',
        late
          ? 'Late payment requires refund review; no spot was reserved.'
          : 'Receipt submitted for owner verification.',
        payment.id,
      );
      return { paymentId: payment.id, late };
    },
    res,
    next,
  );
});
router.post('/:id/reservation/review', async (req, res, next) => {
  const body = req.body || {},
    note = typeof body.note === 'string' ? body.note.trim() : '';
  if (
    body.confirmAction !== true ||
    !['approve', 'decline'].includes(body.action) ||
    note.length > 500 ||
    (body.action === 'decline' && note.length < 5) ||
    (body.action === 'approve' && body.receivedConfirmed !== true)
  )
    return next(
      fail(
        'Confirm the receipt decision. Verify funds before approving; give a reason when declining.',
      ),
    );
  await transact(
    async (client) => {
      const grant = await management.scope(client, req);
      const b = await lifecycle.lock(client, req.params.id, req.user, grant);
      if (!grant && !owner(b, req.user))
        throw fail('Only the property owner or admin can review this receipt.', 403);
      const p = (
        await client.query(
          "SELECT * FROM payments WHERE booking_id=$1 AND payment_for='reservation' AND payment_status='pending' FOR UPDATE",
          [b.id],
        )
      ).rows[0];
      if (!p) throw fail('This receipt was already reviewed. Refresh before continuing.', 409);
      if (grant && String(p.id) !== String(body.paymentId)) throw fail('The receipt changed. Reopen it.', 409);
      await management.paymentEvent(client, grant, req, b, p, body.action === 'approve' ? 'payment_verified' : 'payment_declined');
      if (body.action === 'approve') await lifecycle.confirmLocked(client, b, p, req.user);
      else {
        await client.query(
          "UPDATE payments SET payment_status='failed',reviewed_by=$2,reviewed_at=NOW(),review_note=$3 WHERE id=$1",
          [p.id, req.user.sub, note],
        );
        if (
          b.status === 'payment_review' &&
          (b.stay_type === 'transient'
            ? require('./transient-schedule').timestamp(b.move_in_date, b.check_in_time) <= Date.now()
            : b.move_in_date < require('../payments/rent-reminders').manilaToday())
        )
          await client.query(
            "UPDATE bookings SET status='expired',reservation_state='expired',reservation_expires_at=NOW(),reservation_review_due_at=NULL,updated_at=NOW() WHERE id=$1",
            [b.id],
          );
        else if (b.status === 'payment_review')
          await client.query(
            `UPDATE bookings SET status='awaiting_payment',reservation_state='unpaid',reservation_expires_at=CASE WHEN stay_type='transient' THEN ${deadlineSql} ELSE NOW()+reservation_hold_hours*INTERVAL '1 hour' END,reservation_review_due_at=NULL,reservation_escalated=FALSE,updated_at=NOW() WHERE id=$1`,
            [b.id],
          );
        else
          await client.query(
            "UPDATE bookings SET reservation_state='cancelled',updated_at=NOW() WHERE id=$1",
            [b.id],
          );
      }
      await lifecycle.audit(
        client,
        b.id,
        req.user.sub,
        body.action === 'approve' ? 'receipt_approved' : 'receipt_declined',
        note,
        p.id,
      );
    },
    res,
    next,
  );
});
router.post('/:id/reservation/record', async (req, res, next) => {
  const body = req.body || {};
  if (
    body.receivedConfirmed !== true ||
    body.confirmAction !== true ||
    !['cash', 'gcash', 'bank_transfer'].includes(body.paymentMethod)
  )
    return next(fail('Choose a payment method and confirm that you received the funds.'));
  const reference = String(body.referenceNumber || '').trim();
  if (reference.length > 100) return next(fail('The reference is too long.'));
  await transact(
    async (client) => {
      const grant = await management.scope(client, req);
      const b = await lifecycle.lock(client, req.params.id, req.user, grant);
      if (!grant && !owner(b, req.user))
        throw fail('Only the property owner or admin can record this payment.', 403);
      await lifecycle.expireLocked(client, b);
      if (!['awaiting_payment', 'expired'].includes(b.status))
        throw fail('Review the existing payment before recording another.', 409);
      if (cents(body.amount) !== Number(b.reservation_fee_cents))
        throw fail('The amount must match the agreed reservation payment.', 409);
      const p = (
        await client.query(
          `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,payment_status,submitted_by_role) VALUES($1,$2,'reservation',$3,$4,'pending',$5) RETURNING *`,
          [b.id, body.amount, body.paymentMethod, reference || null, req.user.role],
        )
      ).rows[0];
      await receiving.capture(client,p);
      await lifecycle.confirmLocked(client, b, p, req.user);
      await management.paymentEvent(client, grant, req, b, p, 'payment_recorded');
    },
    res,
    next,
  );
});
router.post('/:id/reservation/cancel', async (req, res, next) => {
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (req.body.confirmAction !== true || note.length < 5 || note.length > 500)
    return next(fail('Confirm cancellation and provide a reason (5–500 characters).'));
  await transact(
    async (client) => {
      const b = await lifecycle.lock(client, req.params.id, req.user);
      if(req.body.cancellationQuote !== undefined){
        const {preview,validate}=require('./cancellation-preview');
        validate((await preview(client,b,req.user)).quote,req.body.cancellationQuote);
      }
      await lifecycle.cancelLocked(client, b, req.user, note);
    },
    res,
    next,
  );
});
router.post('/:id/reservation/refund', async (req, res, next) => {
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '',
    reference = typeof req.body.referenceNumber === 'string' ? req.body.referenceNumber.trim() : '';
  if (
    req.body.refundedConfirmed !== true ||
    req.body.confirmAction !== true ||
    note.length < 5 ||
    note.length > 500 ||
    reference.length < 3 ||
    reference.length > 100
  )
    return next(
      fail('Confirm the refund was sent outside KALIrent, and enter its reference and reason.'),
    );
  await transact(
    async (client) => {
      const b = await lifecycle.lock(client, req.params.id, req.user);
      if (!owner(b, req.user)) throw fail('Only the owner or admin can document this refund.', 403);
      if(b.stay_type==='transient')throw fail('Use the transient stay refund action so all stay payments are reconciled.',409);
      if (b.reservation_state !== 'refund_required')
        throw fail('Cancel this reservation and review its refund requirement first.', 409);
      const p = (
        await client.query(
          "UPDATE payments SET payment_status='refunded',review_note=$2,reviewed_by=$3,reviewed_at=NOW() WHERE booking_id=$1 AND payment_for='reservation' AND payment_status='paid' RETURNING id",
          [b.id, note + ' · Refund reference: ' + reference, req.user.sub],
        )
      ).rows[0];
      if (!p) throw fail('This reservation has no confirmed payment awaiting a refund.', 409);
      await client.query(
        "UPDATE bookings SET reservation_state='refunded',reservation_credit_cents=0,updated_at=NOW() WHERE id=$1",
        [b.id],
      );
      await lifecycle.audit(client, b.id, req.user.sub, 'refunded', note + ' · ' + reference, p.id);
    },
    res,
    next,
  );
});
router.use((error, req, res, next) => {
  res.status(error.status || (['23505', '40P01'].includes(error.code) ? 409 : 500)).json({
    message: error.status
      ? error.message
      : error.code === '23505'
        ? 'This payment or reference was already submitted. Refresh before retrying.'
        : 'Could not update this reservation. No changes were saved.',
  });
});
module.exports = router;

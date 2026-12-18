const receiving=require('../payments/receiving-accounts');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('../payments/payment-fields');
const { validReceipt } = require('../payments/receipt-image');
const { validDataImage, normalizeImage } = require('../images/image-processing');
const stays = require('./transient-stays'),
  lifecycle = require('./reservation-payments');
const router = express.Router();
router.use('/:id/transient', authenticateToken, (req, res, next) =>
  positiveId(req.params.id) && ['tenant', 'owner', 'admin'].includes(req.user.role)
    ? next()
    : res.status(403).json({ message: 'Choose an accessible stay.' }),
);
const manager = (b, u) =>
  u.role === 'admin' || (u.role === 'owner' && Number(u.sub) === Number(b.owner_id));
const management = require('../property-team/full-management');
async function transaction(req, res, work, allowManager = false) {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const grant = allowManager ? await management.scope(client, req) : null;
    const b = await lifecycle.lock(client, req.params.id, req.user, grant);
    if (b.stay_type !== 'transient') throw stays.fail('This is not a transient booking.', 409);
    const value = await work(client, b, grant);
    await client.query('COMMIT');
    res.json(value || { saved: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || (['23505', '40P01'].includes(error.code) ? 409 : 500)).json({
      message: error.status
        ? error.message
        : 'This stay changed or the operation failed. Refresh before retrying.',
    });
  } finally {
    client?.release();
  }
}
router.get('/:id/transient', async (req, res) =>
  transaction(req, res, async (client, b) => {
    await lifecycle.expireLocked(client, b);
    const summary = await stays.totals(client, b);
    return {
      ...b,
      ...summary,
      move_in_date: stays.day(b.move_in_date),
      move_out_date: stays.day(b.move_out_date),
      can_manage: manager(b, req.user),
      payments: summary.payments.map(
        ({
          id,
          amount,
          payment_for,
          payment_status,
          proof_image,
          review_note,
          payment_method,
          reference_number,
          created_at,
        }) => ({
          id,
          amount,
          payment_for,
          payment_status,
          proof_image,
          review_note,
          payment_method,
          reference_number,
          created_at,
        }),
      ),
      history: (
        await client.query(
          'SELECT action,note,created_at FROM reservation_audit_events WHERE booking_id=$1 ORDER BY id DESC',
          [b.id],
        )
      ).rows,
    };
  }),
);
async function saveBalance(req, res, receipt) {
  const body = req.body || {},
    reference = String(body.referenceNumber || '').trim();
  let proof = null;
  try {
    if (!['cash', 'gcash', 'bank_transfer'].includes(body.paymentMethod) || reference.length > 100)
      throw stays.fail('Choose a payment method and a reference of at most 100 characters.');
    if (receipt) {
      if (
        req.user.role !== 'tenant' ||
        !validReceipt(body.proofImage) ||
        !(await validDataImage(body.proofImage))
      )
        throw stays.fail('Submit a valid receipt photo.');
      proof =
        'data:image/webp;base64,' +
        (await normalizeImage(Buffer.from(body.proofImage.split(',')[1], 'base64'))).toString(
          'base64',
        );
    } else if (body.confirmAction !== true || body.receivedConfirmed !== true)
      throw stays.fail('Confirm that you received the funds.');
  } catch (error) {
    return res.status(error.status || 400).json({ message: error.message });
  }
  return transaction(req, res, async (client, b, grant) => {
    if (receipt ? Number(b.tenant_id) !== Number(req.user.sub) : !grant && !manager(b, req.user))
      throw stays.fail('You cannot submit this payment.', 403);
    if (b.status !== 'confirmed' || b.reservation_state !== 'paid')
      throw stays.fail('Verify the reservation deposit before paying the stay balance.', 409);
    const summary = await stays.totals(client, b);
    if (
      summary.balance_cents < 1 ||
      summary.payments.some(
        (p) =>
          p.payment_for === 'transient_balance' && ['pending', 'paid'].includes(p.payment_status),
      )
    )
      throw stays.fail('A balance payment already exists or is under review.', 409);
    if (cents(body.amount) !== summary.balance_cents)
      throw stays.fail(
        'Pay the displayed outstanding balance exactly. Refresh the stay quote.',
        409,
      );
    const p = (
      await client.query(
        `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,payment_status,submitted_by_role,proof_image,gcash_account_name,gcash_number) VALUES($1,$2,'transient_balance',$3,$4,'pending',$5,$6,$7,$8) RETURNING *`,
        [
          b.id,
          stays.money(summary.balance_cents),
          body.paymentMethod,
          reference || null,
          req.user.role,
          proof,
          b.reservation_account_name,
          b.reservation_account_number,
        ],
      )
    ).rows[0];
    await receiving.capture(client,p);
    if (!receipt)
      await client.query(
        "UPDATE payments SET payment_status='paid',reviewed_by=$2,reviewed_at=NOW(),paid_at=NOW() WHERE id=$1",
        [p.id, req.user.sub],
      );
    await lifecycle.audit(
      client,
      b.id,
      req.user.sub,
      receipt ? 'balance_receipt_submitted' : 'balance_paid',
      receipt ? 'Stay balance receipt awaits verification.' : 'Stay balance received and verified.',
      p.id,
    );
    await management.paymentEvent(client, grant, req, b, p, 'payment_recorded');
    return { paymentId: p.id };
  }, !receipt);
}
router.post('/:id/transient/balance/receipt', (req, res) => saveBalance(req, res, true));
router.post('/:id/transient/balance/record', (req, res) => saveBalance(req, res, false));
router.post('/:id/transient/balance/review', (req, res) =>
  transaction(req, res, async (client, b, grant) => {
    const body = req.body || {},
      note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!grant && !manager(b, req.user))
      throw stays.fail('Only the owner or admin can review this receipt.', 403);
    if (
      body.confirmAction !== true ||
      !['approve', 'decline'].includes(body.action) ||
      note.length > 500 ||
      (body.action === 'approve' ? body.receivedConfirmed !== true : note.length < 5)
    )
      throw stays.fail('Confirm the payment decision; give a reason when declining.');
    const p = (
      await client.query(
        "SELECT * FROM payments WHERE booking_id=$1 AND payment_for='transient_balance' AND payment_status='pending' FOR UPDATE",
        [b.id],
      )
    ).rows[0];
    if (!p) throw stays.fail('This receipt was already reviewed.', 409);
    if (grant && String(p.id) !== String(body.paymentId)) throw stays.fail('The receipt changed. Reopen it.', 409);
    await management.paymentEvent(client, grant, req, b, p, body.action === 'approve' ? 'payment_verified' : 'payment_declined');
    await client.query(
      "UPDATE payments SET payment_status=$2,reviewed_by=$3,reviewed_at=NOW(),review_note=$4,paid_at=CASE WHEN $2='paid' THEN NOW() ELSE paid_at END WHERE id=$1",
      [p.id, body.action === 'approve' ? 'paid' : 'failed', req.user.sub, note || null],
    );
    if (body.action === 'approve' && ['cancelled', 'expired', 'rejected'].includes(b.status))
      await client.query(
        "UPDATE bookings SET transient_refund_cents=transient_refund_cents+$2,reservation_state='refund_required' WHERE id=$1",
        [b.id, cents(p.amount)],
      );
    await lifecycle.audit(
      client,
      b.id,
      req.user.sub,
      body.action === 'approve' ? 'balance_paid' : 'balance_receipt_declined',
      note || 'Stay balance verified.',
      p.id,
    );
  }, true),
);
for (const action of ['check-in', 'check-out'])
  router.post('/:id/transient/' + action, (req, res) =>
    transaction(req, res, async (client, b) => {
      if (!manager(b, req.user))
        throw stays.fail('Only the owner or admin can manage check-in and check-out.', 403);
      if (req.body.confirmAction !== true) throw stays.fail('Confirm this stay action.');
      const today = require('../payments/rent-reminders').manilaToday();
      if (action === 'check-in') {
        if (
          b.status !== 'confirmed' ||
          b.property_status !== 'approved' ||
          today < stays.day(b.move_in_date) ||
          (today >= stays.day(b.move_out_date) && !b.tenant_scheduled) ||
          (b.tenant_scheduled &&
            (Date.now() <
              require('./transient-schedule').timestamp(b.move_in_date, b.check_in_time) ||
              Date.now() >=
                require('./transient-schedule').timestamp(b.move_out_date, b.check_out_time)))
        )
          throw stays.fail('Check-in is available only during the approved stay dates.', 409);
        const summary = await stays.totals(client, b);
        if (
          summary.balance_cents > 0 ||
          summary.payments.some((p) => p.payment_status === 'pending')
        )
          throw stays.fail(
            'Verify all payments and clear the outstanding balance before check-in.',
            409,
          );
        if (
          !(await stays.available(
            client,
            b.room_id,
            stays.day(b.move_in_date),
            stays.day(b.move_out_date),
            b.id,
            b.check_in_time,
            b.check_out_time,
          ))
        )
          throw stays.fail('This room has a conflicting stay. Contact Support.', 409);
      } else if (b.status !== 'checked_in')
        throw stays.fail('Only a checked-in stay can be completed.', 409);
      await client.query('UPDATE bookings SET status=$2,updated_at=NOW() WHERE id=$1', [
        b.id,
        action === 'check-in' ? 'checked_in' : 'completed',
      ]);
      await lifecycle.audit(
        client,
        b.id,
        req.user.sub,
        action === 'check-in' ? 'checked_in' : 'completed',
        action === 'check-in'
          ? 'Guest checked in; stay fully paid.'
          : 'Guest checked out. Stay completed; no recurring rent bills.',
      );
    }),
  );
router.post('/:id/transient/cancel', (req, res) =>
  transaction(req, res, async (client, b) => {
    const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
    if (req.body.confirmAction !== true || note.length < 5 || note.length > 500)
      throw stays.fail('Confirm cancellation and provide a reason (5–500 characters).');
    if(req.body.cancellationQuote !== undefined){
      const {preview,validate}=require('./cancellation-preview');
      validate((await preview(client,b,req.user)).quote,req.body.cancellationQuote);
    }
    await stays.cancel(client, b, req.user, note);
  }),
);
router.post('/:id/transient/refund', (req, res) =>
  transaction(req, res, async (client, b) => {
    const body = req.body || {},
      note = typeof body.note === 'string' ? body.note.trim() : '',
      reference = typeof body.referenceNumber === 'string' ? body.referenceNumber.trim() : '';
    if (!manager(b, req.user))
      throw stays.fail('Only the owner or admin can record a refund.', 403);
    if (
      body.confirmAction !== true ||
      body.refundedConfirmed !== true ||
      note.length < 5 ||
      note.length > 500 ||
      reference.length < 3 ||
      reference.length > 100
    )
      throw stays.fail('Confirm that the refund was returned, and give its reference and reason.');
    const summary = await stays.totals(client, b);
    if (!['cancelled', 'expired', 'rejected'].includes(b.status) || summary.refund_due_cents < 1)
      throw stays.fail('Cancel the stay and review its refund requirement first.', 409);
    const eligible = summary.payments.filter(
      (p) =>
        p.payment_status === 'paid' &&
        !(p.payment_for === 'reservation' && Number(b.transient_forfeit_cents) > 0),
    );
    if (eligible.reduce((sum, p) => sum + cents(p.amount), 0) !== summary.refund_due_cents)
      throw stays.fail('The refund amount changed. Review the verified payments.', 409);
    for (const p of eligible)
      await client.query(
        "UPDATE payments SET payment_status='refunded',reviewed_by=$2,reviewed_at=NOW(),review_note=$3 WHERE id=$1 AND payment_status='paid'",
        [p.id, req.user.sub, note + ' · Refund reference: ' + reference],
      );
    await client.query(
      'UPDATE bookings SET transient_refund_cents=0,reservation_state=$2,reservation_credit_cents=0 WHERE id=$1',
      [b.id, Number(b.transient_forfeit_cents) > 0 ? 'forfeited' : 'refunded'],
    );
    await lifecycle.audit(client, b.id, req.user.sub, 'refunded', note + ' · ' + reference);
  }),
);
module.exports = router;

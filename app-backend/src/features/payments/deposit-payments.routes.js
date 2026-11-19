const receiving=require('./receiving-accounts');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const { validReceipt } = require('./receipt-image');
const { validDataImage } = require('../images/image-processing');
const router = express.Router();
router.use(authenticateToken);

const context = `FROM bookings b JOIN leases l ON l.booking_id=b.id
  JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=b.tenant_id
  WHERE b.status IN ('confirmed','checked_in') AND l.status='active'
  AND (($2='tenant' AND b.tenant_id=$1) OR ($2='owner' AND bh.owner_id=$1))`;
const fields = `b.id AS booking_id,b.booking_reference,b.deposit_amount,b.deposit_months,l.monthly_rate,
  to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month,
  r.room_number,bh.name AS boarding_house_name,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,
  u.full_name AS tenant_name,u.email AS tenant_email`;
const balances = `SELECT COALESCE(SUM(amount) FILTER(WHERE payment_status IN ('paid','refunded')),0) AS paid,
  COALESCE(BOOL_OR(payment_status='pending'),false) AS pending,
  COALESCE(BOOL_OR(payment_status='refunded'),false) AS refunded,
  (array_agg(id ORDER BY created_at DESC,id DESC) FILTER(WHERE payment_status IN ('pending','paid','refunded')))[1] AS payment_id
  FROM payments WHERE booking_id=$1 AND payment_for='deposit' AND gateway_livemode IS DISTINCT FROM false`;
function withBalance(row, balance) {
  const required = Math.max(0, cents(row.deposit_amount || 0));
  const paid = cents(balance.paid || 0);
  const remaining = balance.refunded ? 0 : Math.max(0, required - paid);
  return {
    ...row,
    amount: (remaining / 100).toFixed(2),
    paid_amount: (paid / 100).toFixed(2),
    payment_id: balance.payment_id || null,
    payment_status: balance.refunded
      ? 'refunded'
      : remaining === 0
        ? 'paid'
        : balance.pending
          ? 'pending'
          : 'unpaid',
    can_pay: required > 0 && remaining > 0 && !balance.pending && !balance.refunded,
  };
}
router.get('/', async (req, res) => {
  if (!['tenant', 'owner'].includes(req.user.role))
    return res
      .status(403)
      .json({ message: 'Deposit balances are available to tenants and owners.' });
  try {
    const rows = (
      await db.query(
        `SELECT ${fields},deposit_balance.* ${context.replace(
          'WHERE b.status',
          `LEFT JOIN LATERAL (${balances.replace('booking_id=$1', 'booking_id=b.id')}) deposit_balance ON true WHERE b.status`,
        )}
      AND (b.deposit_amount>0 OR deposit_balance.paid>0) ORDER BY l.start_date DESC,b.id DESC`,
        [req.user.sub, req.user.role],
      )
    ).rows;
    res.set('Cache-Control', 'no-store').json(rows.map((row) => withBalance(row, row)));
  } catch {
    res.status(500).json({ message: 'Could not load deposit balances. Please try again.' });
  }
});
router.get('/:id', async (req, res) => {
  if (!positiveId(req.params.id))
    return res.status(400).json({ message: 'Invalid lease booking.' });
  try {
    const row = (
      await db.query(`SELECT ${fields} ${context} AND b.id=$3`, [
        req.user.sub,
        req.user.role,
        req.params.id,
      ])
    ).rows[0];
    if (!row)
      return res
        .status(404)
        .json({ message: 'An accepted active lease in your account is required.' });
    const balance = (await db.query(balances, [row.booking_id])).rows[0];
    res.set('Cache-Control', 'no-store').json(withBalance(row, balance));
  } catch {
    res.status(500).json({ message: 'Could not load this deposit. Please try again.' });
  }
});
async function submit(req, res, ownerRecorded) {
  if (req.user.role !== (ownerRecorded ? 'owner' : 'tenant'))
    return res
      .status(403)
      .json({ message: 'This deposit action is not available for your account.' });
  const { amount, paymentMethod = 'gcash', proofImage, receivedConfirmed } = req.body;
  const reference =
    typeof req.body.referenceNumber === 'string' ? req.body.referenceNumber.trim() : '';
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (
    !positiveId(req.params.id) ||
    !Number.isFinite(cents(amount)) ||
    cents(amount) <= 0 ||
    !['gcash', 'bank_transfer', 'cash'].includes(paymentMethod) ||
    reference.length > 100 ||
    note.length > 500 ||
    (ownerRecorded && receivedConfirmed !== true)
  )
    return res
      .status(400)
      .json({
        message:
          'Choose a valid deposit and payment method, and confirm money received when recording it.',
      });
  if (!ownerRecorded && (!validReceipt(proofImage) || !(await validDataImage(proofImage))))
    return res
      .status(400)
      .json({ message: 'Upload a valid JPG, PNG or WebP receipt photo up to 5 MB.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const row = (
      await client.query(`SELECT ${fields} ${context} AND b.id=$3 FOR UPDATE OF b,l,bh`, [
        req.user.sub,
        req.user.role,
        req.params.id,
      ])
    ).rows[0];
    if (!row) {
      const e = new Error('An accepted active lease in your own account is required.');
      e.status = 404;
      throw e;
    }
    const balance = (await client.query(balances, [row.booking_id])).rows[0];
    const deposit = withBalance(row, balance);
    if (!deposit.can_pay) {
      const e = new Error(
        balance.pending
          ? 'A deposit receipt is awaiting review. Review it before submitting another payment.'
          : 'No deposit is due. This deposit is already settled or no deposit is required.',
      );
      e.status = 409;
      throw e;
    }
    if (cents(amount) !== cents(deposit.amount)) {
      const e = new Error('The deposit balance changed. Reopen the form before submitting.');
      e.status = 409;
      throw e;
    }
    const payment = (
      await client.query(
        `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,
      payment_status,submitted_by_role,rent_month,proof_image,gcash_account_name,gcash_number,reviewed_by,reviewed_at,paid_at,review_note)
      VALUES($1,$2,'deposit',$3,$4,$5::varchar,$6,NULL,$7,$8,$9,$10,
        CASE WHEN $5::varchar='paid' THEN NOW() ELSE NULL END,CASE WHEN $5::varchar='paid' THEN NOW() ELSE NULL END,$11) RETURNING *`,
        [
          row.booking_id,
          deposit.amount,
          paymentMethod,
          reference || null,
          ownerRecorded ? 'paid' : 'pending',
          ownerRecorded ? 'owner' : 'tenant',
          ownerRecorded ? null : proofImage,
          paymentMethod === 'gcash' ? row.gcash_account_name : null,
          paymentMethod === 'gcash' ? row.gcash_number : null,
          ownerRecorded ? req.user.sub : null,
          ownerRecorded ? note || null : null,
        ],
      )
    ).rows[0];
    await receiving.capture(client,payment);
    await client.query('COMMIT');
    res.status(201).json(payment);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res
      .status(error.status || 500)
      .json({
        message: error.status
          ? error.message
          : 'Could not save the deposit payment. Please try again.',
      });
  } finally {
    client?.release();
  }
}
router.post('/:id/receipt', (req, res) => submit(req, res, false));
router.post('/:id/record', (req, res) => submit(req, res, true));
module.exports = router;

const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db, isAdmin } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const router = express.Router();
const ownerRole = user => isAdmin(user) || user.role === 'owner';
const { resolveOwnerConfig } = require('./merchant-config');

router.get('/options', authenticateToken, async (req, res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({ message: 'Payment options are available to tenants.' });
  try {
    const result = await db.query(`SELECT b.id AS booking_id,b.booking_reference,r.room_number,
      bh.name AS boarding_house_name,bh.owner_id,bh.gcash_account_name,bh.gcash_number,l.monthly_rate,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month
      FROM bookings b JOIN leases l ON l.booking_id=b.id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.tenant_id=$1 AND b.status IN ('confirmed','checked_in') AND l.status='active'
        AND l.monthly_rate>0 ORDER BY l.start_date DESC`, [req.user.sub]);
    res.json(await Promise.all(result.rows.map(async ({ owner_id, ...room }) => {
      const config = await resolveOwnerConfig(owner_id);
      return { ...room, gateway_ready: !!config, gateway_test_mode: config ? !config.live : false };
    })));
  } catch { res.status(500).json({ message: 'Could not load rooms eligible for payment.' }); }
});

router.get('/settings', authenticateToken, async (req, res) => {
  if (!ownerRole(req.user)) return res.status(403).json({ message: 'Only owners can manage GCash accounts.' });
  try {
    const rows = (await db.query(`SELECT id,name,owner_id,gcash_account_name,gcash_number FROM boarding_houses
      ${isAdmin(req.user) ? '' : 'WHERE owner_id=$1'} ORDER BY name`, isAdmin(req.user) ? [] : [req.user.sub])).rows;
    res.json(await Promise.all(rows.map(async ({ owner_id, ...property }) => { const config = await resolveOwnerConfig(owner_id); return { ...property, gateway_ready: !!config, gateway_test_mode: config ? !config.live : false }; })));
  } catch { res.status(500).json({ message: 'Could not load GCash settings.' }); }
});
router.put('/settings/:id', authenticateToken, async (req, res) => {
  if (!ownerRole(req.user)) return res.status(403).json({ message: 'Only owners can manage GCash accounts.' });
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Invalid property id.' });
  const name = typeof req.body.accountName === 'string' ? req.body.accountName.trim() : '';
  const rawNumber = typeof req.body.accountNumber === 'string' ? req.body.accountNumber.replace(/[\s-]/g, '') : '';
  const number = rawNumber.replace(/^\+?63/, '0');
  if (name.length < 2 || name.length > 120 || !/^09\d{9}$/.test(number))
    return res.status(400).json({ message: 'Provide the registered GCash name and a valid Philippine mobile number.' });
  try {
    const result = await db.query(`UPDATE boarding_houses SET gcash_account_name=$1,gcash_number=$2
      WHERE id=$3 ${isAdmin(req.user) ? '' : 'AND owner_id=$4'} RETURNING id,name,gcash_account_name,gcash_number`,
      isAdmin(req.user) ? [name, number, Number(req.params.id)] : [name, number, Number(req.params.id), req.user.sub]);
    if (!result.rowCount) return res.status(404).json({ message: 'Property not found or not owned by you.' });
    res.json(result.rows[0]);
  } catch { res.status(500).json({ message: 'Could not save the GCash receiving account.' }); }
});

router.post('/', authenticateToken, async (req, res, next) => {
  if (req.user.role !== 'tenant') return next();
  const { bookingId, amount, paymentFor = 'rent', paymentMethod, referenceNumber, rentMonth, proofImage, gcashAccountName, gcashNumber } = req.body;
  if (!positiveId(bookingId) || !Number.isFinite(cents(amount)) || cents(amount) <= 0)
    return res.status(400).json({ message: 'Choose a valid booking and positive room fee.' });
  const reference = typeof referenceNumber === 'string' ? referenceNumber.replace(/[\s-]/g, '').toUpperCase() : '';
  if (paymentMethod !== 'gcash' || paymentFor !== 'rent' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(rentMonth ?? '') ||
      !/^[A-Z0-9]{6,100}$/.test(reference))
    return res.status(400).json({ message: 'Select the rent month and enter the GCash transfer reference number.' });
  const match = typeof proofImage === 'string' && proofImage.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length % 4 !== 0 || Buffer.from(match[2], 'base64').length > 5 * 1024 * 1024)
    return res.status(400).json({ message: 'Upload a JPG, PNG, or WebP GCash receipt up to 5 MB.' });
  let client;
  try {
    client = await db.connect(); await client.query('BEGIN');
    const context = (await client.query(`SELECT l.monthly_rate,bh.gcash_account_name,bh.gcash_number,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month
      FROM bookings b JOIN leases l ON l.booking_id=b.id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.id=$1 AND b.tenant_id=$2 AND b.status IN ('confirmed','checked_in') AND l.status='active'
      FOR UPDATE OF b,l,bh`, [Number(bookingId), req.user.sub])).rows[0];
    let error;
    if (!context) error = 'Only your own rooms with an active, accepted lease can receive rent payments.';
    else if (!context.gcash_account_name || !context.gcash_number) error = 'The owner has not configured a GCash receiving account. Message the owner first.';
    else if (gcashAccountName !== context.gcash_account_name || gcashNumber !== context.gcash_number) error = 'The receiving account changed since this form was opened. If you already transferred, contact the owner before making another payment.';
    else if (cents(amount) !== cents(context.monthly_rate)) error = 'The amount must match the monthly room fee. Refresh the payment form.';
    else if (rentMonth < context.start_month || (context.end_month && rentMonth > context.end_month)) error = 'Choose a rent month within the lease dates.';
    if (error) { await client.query('ROLLBACK'); return res.status(400).json({ message: error }); }
    const result = await client.query(`INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,
      payment_status,paid_at,submitted_by_role,rent_month,proof_image,gcash_account_name,gcash_number)
      VALUES($1,$2,'rent','gcash',$3,'pending',NULL,'tenant',$4::date,$5,$6,$7) RETURNING id,booking_id,amount,payment_for,payment_method,reference_number,payment_status,paid_at,created_at,submitted_by_role,to_char(rent_month,'YYYY-MM') AS rent_month,gcash_account_name,gcash_number,review_note,reviewed_at`,
      [Number(bookingId), context.monthly_rate, reference, `${rentMonth}-01`, proofImage, context.gcash_account_name, context.gcash_number]);
    await client.query('COMMIT'); res.status(201).json(result.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.code === '23505' ? 409 : 500).json({ message: error.code === '23505'
      ? 'A payment for this rent month or GCash reference was already submitted. Check your payment records.'
      : 'Could not submit the payment. Please try again.' });
  } finally { client?.release(); }
});
module.exports = router;

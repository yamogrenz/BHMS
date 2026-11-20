const receiving=require('./receiving-accounts');
const {creditSelect,creditForMonth}=require('../bookings/reservation-rules');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db, isAdmin } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const router = express.Router();
const ownerRole = user => isAdmin(user) || user.role === 'owner';
const { validReceipt } = require('./receipt-image');
const {validDataImage}=require('../images/image-processing');

router.get('/options', authenticateToken, async (req, res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({ message: 'Payment options are available to tenants.' });
  try {
    const result = await db.query(`SELECT ${creditSelect},b.id AS booking_id,b.booking_reference,r.room_number,
      bh.name AS boarding_house_name,bh.owner_id,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,l.monthly_rate,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month
      FROM bookings b JOIN leases l ON l.booking_id=b.id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.tenant_id=$1 AND b.status IN ('confirmed','checked_in') AND l.status='active'
        AND l.monthly_rate>0 ORDER BY l.start_date DESC`, [req.user.sub]);
    res.json(result.rows.map(({owner_id,...room})=>room));
  } catch { res.status(500).json({ message: 'Could not load rooms eligible for payment.' }); }
});

router.get('/settings', authenticateToken, async (req, res) => {
  if (!ownerRole(req.user)) return res.status(403).json({ message: 'Only owners can manage receiving accounts.' });
  try {
    const rows = (await db.query(`SELECT id,name,owner_id,gcash_account_name,gcash_number,bank_name,bank_account_name,bank_account_number,cash_enabled,preferred_payment_method FROM boarding_houses
      ${isAdmin(req.user) ? '' : 'WHERE owner_id=$1'} ORDER BY name`, isAdmin(req.user) ? [] : [req.user.sub])).rows;
    res.json(rows.map(({owner_id,...property})=>property));
  } catch { res.status(500).json({ message: 'Could not load receiving accounts.' }); }
});
router.put('/settings/:id', require('../auth/sessions').browserSession, authenticateToken, async (req, res) => {
  if (!ownerRole(req.user)) return res.status(403).json({ message: 'Only owners can manage receiving accounts.' });
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Invalid property id.' });
  const checked=receiving.validate(req.body);
  if(checked.error)return res.status(400).json({message:checked.error});
  const values=receiving.fields.map(field=>checked.value[field]);
  let client;
  try {
    client=await db.connect(); await client.query('BEGIN');
    const user=await require('../auth/security-proofs').grant(client,req,'receiving:'+Number(req.params.id),req.body?.grant);
    const result = await client.query(`UPDATE boarding_houses SET ${receiving.fields.map((field,index)=>field+'=$'+(index+1)).join(',')} WHERE id=$8 ${isAdmin(req.user)?'':'AND owner_id=$9'} RETURNING id,name,${receiving.select('boarding_houses')}`, [...values,Number(req.params.id),...(isAdmin(req.user)?[]:[req.user.sub])]);
    if (!result.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Property not found or not owned by you.' }); }
    await require('../../shared/persistent-rate-limit').audit(client,req,'receiving_accounts_changed',user.id);
    await require('../auth/auth-mail').enqueue(client,'notice',{email:user.email,subject:'KALIrent receiving accounts updated',text:'Your payment receiving details were changed. If this was not you, contact KALIrent Support immediately.'});
    await client.query('COMMIT'); res.json(result.rows[0]);
  } catch(error) { if(client)await client.query('ROLLBACK'); res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not save the receiving accounts.' }); } finally { client?.release(); }
});

router.post('/', authenticateToken, async (req, res, next) => {
  if (req.user.role !== 'tenant') return next();
  const { bookingId, amount, paymentFor = 'rent', paymentMethod = 'gcash', referenceNumber, rentMonth, proofImage } = req.body;
  if (!positiveId(bookingId) || !Number.isFinite(cents(amount)) || cents(amount) <= 0)
    return res.status(400).json({ message: 'Choose a valid booking and positive room fee.' });
  const reference = typeof referenceNumber === 'string' ? referenceNumber.replace(/[\s-]/g, '').toUpperCase() : '';
  if (!['gcash','bank_transfer','cash'].includes(paymentMethod) || paymentFor !== 'rent' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(rentMonth ?? '') || (reference && !/^[A-Z0-9]{6,100}$/.test(reference)))
    return res.status(400).json({message:'Choose a valid rent month and payment method. A reference number is optional (6–100 letters or digits).'});
  if (!validReceipt(proofImage) || !(await validDataImage(proofImage))) return res.status(400).json({message:'Upload a valid JPG, PNG, or WebP receipt photo up to 5 MB.'});
  let client;
  try {
    client = await db.connect(); await client.query('BEGIN');
    const context = (await client.query(`SELECT ${creditSelect},l.monthly_rate,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month
      FROM bookings b JOIN leases l ON l.booking_id=b.id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.id=$1 AND b.tenant_id=$2 AND b.status IN ('confirmed','checked_in') AND l.status='active'
      FOR UPDATE OF b,l,bh`, [Number(bookingId), req.user.sub])).rows[0];
    let error;
    if (!context) error = 'Only your own rooms with an active, accepted lease can receive rent payments.';
    else if (cents(amount) !== cents(context.monthly_rate)-creditForMonth(context,rentMonth)) error = 'The amount must match the monthly room fee. Refresh the payment form.';
    else if (rentMonth < context.start_month || (context.end_month && rentMonth > context.end_month)) error = 'Choose a rent month within the lease dates.';
    if (error) { await client.query('ROLLBACK'); return res.status(400).json({ message: error }); }
    const balance = (await client.query(`SELECT COALESCE(SUM(amount) FILTER (WHERE payment_status='paid'),0) AS paid,
      BOOL_OR(payment_status='pending') AS pending FROM payments WHERE booking_id=$1 AND rent_month=$2::date
      AND payment_for='rent' AND gateway_livemode IS DISTINCT FROM false`, [Number(bookingId), `${rentMonth}-01`])).rows[0];
    if (balance?.pending || Number(balance?.paid || 0)>0) {
      await client.query('ROLLBACK');
      return res.status(409).json({message:'This rent month already has a payment or pending receipt. Check your payment records or contact your owner.'});
    }
    const result = await client.query(`INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,
      payment_status,paid_at,submitted_by_role,rent_month,proof_image,gcash_account_name,gcash_number)
      VALUES($1,$2,'rent',$8,$3,'pending',NULL,'tenant',$4::date,$5,$6,$7) RETURNING id,booking_id,amount,payment_for,payment_method,reference_number,payment_status,paid_at,created_at,submitted_by_role,to_char(rent_month,'YYYY-MM') AS rent_month,gcash_account_name,gcash_number,review_note,reviewed_at`,
      [Number(bookingId), ((cents(context.monthly_rate)-creditForMonth(context,rentMonth))/100).toFixed(2), reference || null, `${rentMonth}-01`, proofImage, paymentMethod==='gcash' ? context.gcash_account_name : null, paymentMethod==='gcash' ? context.gcash_number : null, paymentMethod]);
    await receiving.capture(client,result.rows[0]);
    await client.query('COMMIT'); res.status(201).json(result.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || (error.code === '23505' ? 409 : 500)).json({ message: error.status ? error.message : error.code === '23505'
      ? 'A receipt for this rent month or reference is already pending or paid. Check your payment records before resubmitting.'
      : 'Could not submit the payment. Please try again.' });
  } finally { client?.release(); }
});
module.exports = router;

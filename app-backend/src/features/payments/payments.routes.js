const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db, getBookingWithAccess, canAccessBooking, isAdmin } = require('../../shared/http-helpers');
const { columns, joins, details, positiveId, cents } = require('./payment-fields');
const router = express.Router();
router.use(require('./rent-reminders.routes.js').router);
router.use('/merchant-connection', require('./merchant-settings.routes.js'));
router.use('/gateway', require('./gateway.routes.js').router);
router.use(require('./tenant-payments.routes.js'));
router.get('/', authenticateToken, async (req, res) => {
  try {
    let q = `SELECT ${columns},${details} ${joins}`;
    let v = [];
    if (!isAdmin(req.user)) {
      q += req.user.role === 'owner' ? ' WHERE bh.owner_id=$1' : ' WHERE b.tenant_id=$1';
      v = [req.user.sub];
    }
    q += ' ORDER BY p.created_at DESC';
    res.json((await db.query(q, v)).rows);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.get('/:id', authenticateToken, async (req, res) => {
  const id = positiveId(req.params.id) ? Number(req.params.id) : null;
  if (!id) return res.status(400).json({ message: 'Invalid payment id.' });
  try {
    const scope = isAdmin(req.user) ? '' : req.user.role === 'owner' ? ' AND bh.owner_id=$2' : ' AND b.tenant_id=$2';
    const r = await db.query(`SELECT ${columns},${details},p.proof_image,
      (SELECT a.approved_at FROM payment_gateway_attempts a WHERE a.payment_id=p.id) AS approved_at ${joins} WHERE p.id=$1${scope}`, isAdmin(req.user) ? [id] : [id, req.user.sub]);
    if (!r.rowCount) return res.status(404).json({ message: 'Payment not found.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/', authenticateToken, async (req, res) => {
  if (!isAdmin(req.user) && req.user.role !== 'owner') return res.status(403).json({ message: 'Not allowed to record this payment.' });
  const { bookingId, amount, paymentFor = 'rent', paymentMethod, referenceNumber } = req.body;
  if (!positiveId(bookingId) || !Number.isFinite(cents(amount)) || cents(amount) <= 0 || !['rent','deposit','utility','other'].includes(paymentFor) || !['cash','gcash','bank_transfer','card'].includes(paymentMethod))
    return res.status(400).json({ message: 'Choose a valid booking, amount, payment type, and payment method.' });
  try {
    const booking = await getBookingWithAccess(bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (!canAccessBooking(req.user, booking))
      return res.status(403).json({ message: 'Not allowed to add this payment.' });
    const waiting=(await db.query("SELECT EXISTS(SELECT 1 FROM leases WHERE booking_id=$1 AND status='pending_verification') AS invitation_pending",[bookingId])).rows[0];
    if(waiting?.invitation_pending) return res.status(409).json({message:'The tenant must claim their invitation before payments can be recorded for this lease.'});
    const r = await db.query(
      `INSERT INTO payments(booking_id,amount,payment_for,payment_method,reference_number,payment_status,paid_at,submitted_by_role) VALUES($1,$2,$3,$4,$5,'paid',CURRENT_TIMESTAMP,$6) RETURNING *`,
      [bookingId, amount, paymentFor, paymentMethod, referenceNumber || null, req.user.role],
    );
    res.status(201).json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.put('/:id', authenticateToken, async (req, res) => {
  const id = positiveId(req.params.id) ? Number(req.params.id) : null;
  if (!id) return res.status(400).json({ message: 'Invalid payment id.' });
  if (!isAdmin(req.user) && req.user.role !== 'owner') return res.status(403).json({ message: 'Only the owner or admin can review a payment.' });
  const status = req.body.paymentStatus;
  const note = typeof req.body.reviewNote === 'string' ? req.body.reviewNote.trim() : '';
  if (!['paid','failed','pending','refunded'].includes(status) || note.length > 500 || (req.body.referenceNumber != null && (typeof req.body.referenceNumber !== 'string' || req.body.referenceNumber.length > 100)))
    return res.status(400).json({ message: 'Choose a valid payment status and a review note up to 500 characters.' });
  try {
    const old = await db.query('SELECT * FROM payments WHERE id=$1', [id]);
    if (!old.rowCount) return res.status(404).json({ message: 'Payment not found.' });
    const booking = await getBookingWithAccess(old.rows[0].booking_id);
    if (!booking || (!isAdmin(req.user) && Number(booking.owner_id) !== Number(req.user.sub)))
      return res.status(403).json({ message: 'Only the owner or admin can update a payment.' });
    if (old.rows[0].payment_provider) return res.status(409).json({ message: 'Gateway payments are verified by the provider, not manually. Manage refunds in the merchant dashboard.' });
    const tenantSubmission = old.rows[0].submitted_by_role === 'tenant' && old.rows[0].rent_month;
    if (tenantSubmission && (old.rows[0].payment_status !== 'pending' || !['paid','failed'].includes(status)))
      return res.status(409).json({ message: 'This submission has already been reviewed. Refresh the payment record.' });
    if (tenantSubmission && status === 'failed' && !note) return res.status(400).json({ message: 'Provide a reason so the tenant can correct the submission.' });
    if (tenantSubmission && status === 'paid' && req.body.receiptConfirmed !== true)
      return res.status(400).json({ message: 'Confirm that you checked your transaction history and received this payment before marking it paid.' });
    const r = await db.query(
      `UPDATE payments p SET payment_status=$1,review_note=$2,reviewed_at=CURRENT_TIMESTAMP,
        reference_number=COALESCE($5,reference_number),
        paid_at=CASE WHEN $1='paid' THEN CURRENT_TIMESTAMP WHEN $1='pending' THEN NULL ELSE paid_at END WHERE p.id=$3
        ${tenantSubmission ? "AND p.payment_status='pending'" : ''}
        AND EXISTS (SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
          WHERE b.id=p.booking_id AND ($4::bigint IS NULL OR bh.owner_id=$4)) RETURNING *`,
      [status, note || null, id, isAdmin(req.user) ? null : req.user.sub, tenantSubmission ? null : req.body.referenceNumber || null],
    );
    if (!r.rowCount) return res.status(409).json({ message: 'The payment changed or is no longer accessible. Refresh before reviewing.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.delete('/:id', authenticateToken, async (req, res) => {
  const id = positiveId(req.params.id) ? Number(req.params.id) : null;
  if (!id) return res.status(400).json({ message: 'Invalid payment id.' });
  if (!isAdmin(req.user) && req.user.role !== 'owner') return res.status(403).json({ message: 'Only the owner or admin can delete a payment.' });
  try {
    const old = await db.query('SELECT booking_id,payment_provider FROM payments WHERE id=$1', [id]);
    if (!old.rowCount) return res.status(404).json({ message: 'Payment not found.' });
    const booking = await getBookingWithAccess(old.rows[0].booking_id);
    if (!booking || (!isAdmin(req.user) && Number(booking.owner_id) !== Number(req.user.sub)))
      return res.status(403).json({ message: 'Only the owner or admin can delete a payment.' });
    if (old.rows[0].payment_provider) return res.status(409).json({ message: 'Gateway transaction records must be preserved for payment reconciliation.' });
    await db.query('DELETE FROM payments WHERE id=$1', [id]);
    res.status(204).end();
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
module.exports = router;

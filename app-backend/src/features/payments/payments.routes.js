const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db, getBookingWithAccess, canAccessBooking, isAdmin } = require('../../shared/http-helpers');
const { columns, joins, details, positiveId, cents } = require('./payment-fields');
const router = express.Router();
router.use(require('./acknowledgments.routes'));
router.use('/monthly-bills',require('./monthly-bills.routes'));
router.use('/deposits',require('./deposit-payments.routes'));
router.use(require('./owner-payments.routes'));
router.use('/utilities',require('./utility-billing.routes'));
router.use(require('./rent-reminders.routes.js').router);
router.use(['/merchant-connection','/gateway'],(req,res)=>res.status(410).json({message:'Online payment processing has been removed. Submit a receipt for owner verification.'}));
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
      (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'from_status',e.from_status,'to_status',e.to_status,'note',e.note,'created_at',e.created_at,'actor_name',u.full_name) ORDER BY e.id),'[]'::jsonb) FROM payment_audit_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.payment_id=p.id) AS history,
      (SELECT a.approved_at FROM payment_gateway_attempts a WHERE a.payment_id=p.id) AS approved_at ${joins} WHERE p.id=$1${scope}`, isAdmin(req.user) ? [id] : [id, req.user.sub]);
    if (!r.rowCount) return res.status(404).json({ message: 'Payment not found.' });
    if(r.rows[0].utility_charge_id){
      r.rows[0].utility_charge=(await db.query(`SELECT c.electricity_cents,c.water_cents,ub.tenant_count
        FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id WHERE c.id=$1`,[r.rows[0].utility_charge_id])).rows[0];
    }
    res.json(await require('./monthly-bills').groupedDetails(db,r.rows[0]));
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
// Tenant receipts are handled above. Retire the unallocated owner/admin write
// path so every received payment uses a validated bill-specific transaction.
router.post('/', authenticateToken, (req, res) => {
  if (!isAdmin(req.user) && req.user.role !== 'owner') return res.status(403).json({message:'Not allowed to record this payment.'});
  if (req.body.paymentFor === 'deposit') return res.status(409).json({message:'Use the lease deposit receipt or Record payment action so the required amount and payment status are checked.'});
  res.status(410).json({code:'LEGACY_PAYMENT_RECORDING_REMOVED',message:'Use Record payment for an accepted lease and billing month, or the dedicated utility, deposit or reservation action.'});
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
    if(booking?.stay_type==='transient')return res.status(409).json({message:'Review transient payments in booking details so the stay balance stays consistent.'});
    if (!booking || (!isAdmin(req.user) && Number(booking.owner_id) !== Number(req.user.sub)))
      return res.status(403).json({ message: 'Only the owner or admin can update a payment.' });
    if(old.rows[0].payment_for==='reservation')return res.status(409).json({message:'Review reservation payments in booking details.'});
    if(old.rows[0].receipt_group_id)return require('./receipt-group-review').reviewGroup(req,res,old.rows[0]);
    if (old.rows[0].payment_provider) return res.status(409).json({ message: 'This is a historical online payment and cannot be changed through receipt review.' });
    if(old.rows[0].payment_status!=='pending'||!['paid','failed'].includes(status))return res.status(409).json({message:'Reviewed payments are preserved. Use the documented refund action for a paid payment, or submit a new receipt after a decline.'});
    const tenantSubmission = old.rows[0].submitted_by_role === 'tenant' && (old.rows[0].rent_month || old.rows[0].payment_for === 'deposit');
    if (tenantSubmission && (old.rows[0].payment_status !== 'pending' || !['paid','failed'].includes(status)))
      return res.status(409).json({ message: 'This submission has already been reviewed. Refresh the payment record.' });
    if (tenantSubmission && !old.rows[0].proof_image) return res.status(409).json({message:'A receipt photo is required before this payment can be reviewed.'});
    if (tenantSubmission && status === 'failed' && !note) return res.status(400).json({ message: 'Provide a reason so the tenant can correct the submission.' });
    if (tenantSubmission && status === 'paid' && req.body.receiptConfirmed !== true)
      return res.status(400).json({ message: 'Confirm that you checked your transaction history and received this payment before marking it paid.' });
    const r = await db.query(
      `UPDATE payments p SET payment_status=$1::varchar,review_note=$2,reviewed_at=CURRENT_TIMESTAMP,reviewed_by=$6,
        reference_number=COALESCE($5,reference_number),
        paid_at=CASE WHEN $1::varchar='paid' THEN CURRENT_TIMESTAMP WHEN $1::varchar='pending' THEN NULL ELSE paid_at END WHERE p.id=$3
        ${tenantSubmission ? "AND p.payment_status='pending'" : ''}
        AND EXISTS (SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
          WHERE b.id=p.booking_id AND ($4::bigint IS NULL OR bh.owner_id=$4)) RETURNING *`,
      [status, note || null, id, isAdmin(req.user) ? null : req.user.sub, tenantSubmission ? null : req.body.referenceNumber || null,req.user.sub],
    );
    if (!r.rowCount) return res.status(409).json({ message: 'The payment changed or is no longer accessible. Refresh before reviewing.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/:id/refund',authenticateToken,async(req,res)=>{
  if(!positiveId(req.params.id)||!['owner','admin'].includes(req.user.role))return res.status(403).json({message:'Only the owner or admin can document a refund.'});
  const note=typeof req.body.reason==='string'?req.body.reason.trim():'';
  if(req.body.confirmRefund!==true||note.length<5||note.length>500)return res.status(400).json({message:'Confirm the money was refunded outside KALIrent and provide a reason (5–500 characters).'});
  try {
    const result=await db.query(`UPDATE payments p SET payment_status='refunded',review_note=$2,reviewed_at=NOW(),reviewed_by=$3
      WHERE p.id=$1 AND p.payment_status='paid' AND p.payment_provider IS NULL AND p.payment_for<>'reservation'
      AND to_jsonb(p)->>'receipt_group_id' IS NULL
      AND EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=p.booking_id AND COALESCE(to_jsonb(b)->>'stay_type','monthly')<>'transient' AND ($4::bigint IS NULL OR bh.owner_id=$4)) RETURNING *`,[Number(req.params.id),note,req.user.sub,isAdmin(req.user)?null:req.user.sub]);
    if(!result.rowCount){
      const grouped=(await db.query("SELECT *,to_jsonb(p)->>'receipt_group_id' AS receipt_group_id FROM payments p WHERE id=$1",[Number(req.params.id)])).rows[0];
      if(grouped?.receipt_group_id)return require('./receipt-group-review').reviewGroup(req,res,grouped,true);
      return res.status(409).json({message:'Only an accessible, confirmed receipt payment can be marked refunded.'});
    }
    res.json(result.rows[0]);
  }catch{res.status(500).json({message:'Could not record the refund.'});}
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
    if (old.rows[0].payment_provider) return res.status(409).json({ message: 'Historical online payment records must be preserved.' });
    res.status(409).json({message:'Payment history is preserved. Decline a pending receipt or document a refund for a paid record instead of deleting it.'});
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
module.exports = router;

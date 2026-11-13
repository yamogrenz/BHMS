const { db, isAdmin } = require('../../shared/http-helpers');
const { groupedDetails } = require('./monthly-bills');
async function reviewGroup(req, res, record, refund = false) {
  const note = String(refund ? req.body.reason || '' : req.body.reviewNote || '').trim(),
    status = refund ? 'refunded' : req.body.paymentStatus;
  if (
    refund
      ? req.body.confirmRefund !== true || note.length < 5 || note.length > 500
      : !['paid', 'failed'].includes(status) ||
        note.length > 500 ||
        (status === 'paid' && req.body.receiptConfirmed !== true) ||
        (status === 'failed' && !note)
  )
    return res
      .status(400)
      .json({
        message: refund
          ? 'Confirm the external refund and provide a reason.'
          : 'Verify the receipt and money received, or provide a decline reason.',
      });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const items = (
      await client.query(
        `SELECT p.*,bh.owner_id FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE to_jsonb(p)->>'receipt_group_id'=$1 ORDER BY p.id FOR UPDATE OF p`,
        [record.receipt_group_id],
      )
    ).rows;
    if (
      !items.length ||
      items.some(
        (p) =>
          (!isAdmin(req.user) && Number(p.owner_id) !== Number(req.user.sub)) ||
          p.payment_status !== (refund ? 'paid' : 'pending') ||
          p.payment_provider,
      ) ||
      (!refund && !items.some((p) => p.proof_image))
    )
      throw Object.assign(
        new Error('The receipt was already reviewed or is not accessible. Refresh the payment.'),
        { status: 409 },
      );
    const updated = (
      await client.query(
        `UPDATE payments SET payment_status=$1::varchar,review_note=$2,reviewed_by=$3,reviewed_at=NOW(),paid_at=CASE WHEN $1::varchar='paid' THEN NOW() ELSE paid_at END WHERE receipt_group_id=$4 RETURNING *`,
        [status, note || null, req.user.sub, record.receipt_group_id],
      )
    ).rows;
    const result = await groupedDetails(client, { ...record, ...updated[0] });
    await client.query('COMMIT');
    res.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res
      .status(error.status || 500)
      .json({
        message: error.status
          ? error.message
          : 'Could not update the receipt. No bills were changed.',
      });
  } finally {
    client?.release();
  }
}
module.exports = { reviewGroup };

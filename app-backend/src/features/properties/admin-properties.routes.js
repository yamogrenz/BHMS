const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const permits=require('./permit-compliance');
const {permitDetails}=require('./mayors-permit');
const {manilaToday}=require('../payments/rent-reminders');
const router = express.Router();
const statuses = ['pending', 'approved', 'suspended'];
const propertyId = (value) =>
  /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
    ? Number(value)
    : null;
const propertyLinksQuery = `SELECT jsonb_build_object(
  'rooms',(SELECT COUNT(*) FROM rooms r WHERE r.boarding_house_id=$1),
  'bookings',(SELECT COUNT(*) FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE r.boarding_house_id=$1),
  'visit requests',(SELECT COUNT(*) FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE r.boarding_house_id=$1),
  'leases',(SELECT COUNT(*) FROM leases l JOIN rooms r ON r.id=l.room_id WHERE r.boarding_house_id=$1),
  'payments',(SELECT COUNT(*) FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id WHERE r.boarding_house_id=$1),
  'payment attempts',(SELECT COUNT(*) FROM payment_gateway_attempts a JOIN payments p ON p.id=a.payment_id JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id WHERE r.boarding_house_id=$1)
) AS linked_record_counts`;
const linkedCounts = async (connection, id,property) => {
  const counts=(await connection.query(propertyLinksQuery, [id])).rows[0].linked_record_counts;
  if(property?.permit_workflow_enabled==='true'){
    const result=(await connection.query('SELECT (SELECT COUNT(*) FROM property_permit_events WHERE property_id=$1)+(SELECT COUNT(*) FROM property_permit_submissions WHERE property_id=$1) AS count',[id])).rows[0];
    if(Number(result?.count)>0)counts['permit review history']=Number(result.count);
  }
  return {...counts,...await require('../property-team/linked-records').propertyCounts(connection,id)};
};
const hasLinks = (counts) => Object.values(counts).some((count) => Number(count) > 0);

router.get(
  '/:id/deletion-check',
  authenticateToken,
  authorize('users:manage'),
  async (req, res) => {
    const id = propertyId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid property id.' });
    try {
      const property = (
        await db.query("SELECT id,owner_id,name,status,to_jsonb(boarding_houses)->>'permit_workflow_enabled' AS permit_workflow_enabled FROM boarding_houses WHERE id=$1", [id])
      ).rows[0];
      if (!property)
        return res.status(404).json({ message: 'Property no longer exists. Refresh the list.' });
      const counts = await linkedCounts(db, id,property);
      res
        .set('Cache-Control', 'no-store')
        .json({ property, canDelete: !hasLinks(counts), linkedRecordCounts: counts });
    } catch {
      res.status(503).json({ message: 'Could not check linked records. No property was changed.' });
    }
  },
);

router.post('/:id/status', authenticateToken, authorize('users:manage'), async (req, res) => {
  const id = propertyId(req.params.id);
  const { status, expectedStatus, confirmChange } = req.body || {};
  if (
    !id ||
    !['approved', 'suspended'].includes(status) ||
    !statuses.includes(expectedStatus) ||
    confirmChange !== true
  )
    return res
      .status(400)
      .json({ message: 'Choose a valid property status and explicitly confirm the change.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const property = (
      await client.query(
        "SELECT id,owner_id,name,status,to_jsonb(boarding_houses)->>'permit_workflow_enabled' AS permit_workflow_enabled,to_jsonb(boarding_houses)->'permit_details' AS permit_details,to_jsonb(boarding_houses)->'permit_images' AS permit_images,to_jsonb(boarding_houses)->>'permit_verified_year' AS permit_verified_year,to_jsonb(boarding_houses)->>'permit_previous_verified_year' AS permit_previous_verified_year FROM boarding_houses WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!property) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Property no longer exists. Refresh the list.' });
    }
    if (property.status !== expectedStatus) {
      await client.query('ROLLBACK');
      return res
        .status(409)
        .json({
          code: 'PROPERTY_CHANGED',
          message: 'The property status changed. Close this card and refresh before trying again.',
        });
    }
    if(status==='approved'&&property.permit_workflow_enabled==='true'){
      if(property.permit_verified_year&&!permits.current(property)) {await client.query('ROLLBACK');return res.status(409).json({message:'Review a current permit renewal before activating this property.'});}
      if(!property.permit_verified_year){
        let details;try{details=permitDetails(property.permit_details);if(details.permitYear!==Number(manilaToday().slice(0,4))||details.issuedDate>manilaToday()||!property.permit_images?.length)throw Error();}catch{await client.query('ROLLBACK');return res.status(409).json({message:'A current-year permit and its document photos are required before approval.'});}
        await client.query('UPDATE boarding_houses SET permit_verified_year=$2,permit_details=$3::jsonb,permit_revision=permit_revision+1 WHERE id=$1',[id,details.permitYear,JSON.stringify(details)]);
        await permits.audit(client,id,req.user.sub,'initial_permit_approved','Current-year permit verified through December 31.',null,{permit_details:details,permit_images:property.permit_images});
      }
    }
    const updated = (
      await client.query('UPDATE boarding_houses SET status=$1 WHERE id=$2 RETURNING *', [
        status,
        id,
      ])
    ).rows[0];
    await client.query('COMMIT');
    res.json(updated);
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res
      .status(503)
      .json({
        message: 'The status change could not be confirmed. Refresh the property before retrying.',
      });
  } finally {
    client?.release();
  }
});

async function deleteAdminProperty(req, res) {
  const id = propertyId(req.params.id);
  if (!id || req.body?.confirmDeletion !== true || !statuses.includes(req.body?.expectedStatus))
    return res
      .status(400)
      .json({ message: 'Explicitly confirm permanent deletion of a valid property.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    // FOR UPDATE also prevents new rooms from acquiring a parent FK during this check.
    const property = (
      await client.query(
        "SELECT id,owner_id,name,status,to_jsonb(boarding_houses)->>'permit_workflow_enabled' AS permit_workflow_enabled FROM boarding_houses WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!property) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Property no longer exists. Refresh the list.' });
    }
    if (property.status !== req.body.expectedStatus) {
      await client.query('ROLLBACK');
      return res
        .status(409)
        .json({
          code: 'PROPERTY_CHANGED',
          message: 'The property status changed. Refresh before deleting. Nothing was deleted.',
        });
    }
    const counts = await linkedCounts(client, id,property);
    if (hasLinks(counts)) {
      await client.query('ROLLBACK');
      return res
        .status(409)
        .json({
          code: 'PROPERTY_HAS_LINKED_RECORDS',
          message:
            'This property has rooms or linked history and cannot be deleted. Deactivate it instead. No records were deleted.',
          property,
          linkedRecordCounts: counts,
        });
    }
    const deleted = await client.query('DELETE FROM boarding_houses WHERE id=$1 RETURNING id', [
      id,
    ]);
    if (deleted.rows.length !== 1) throw new Error('Property changed during deletion.');
    await client.query('COMMIT');
    res.status(204).end();
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res
      .status(error.code === '23503' ? 409 : 503)
      .json({
        ...(error.code === '23503' ? { code: 'PROPERTY_HAS_LINKED_RECORDS' } : {}),
        message:
          error.code === '23503'
            ? 'Linked records prevent deletion. Deactivate this property instead. Nothing was deleted.'
            : 'Deletion could not be confirmed. Refresh the list before retrying.',
      });
  } finally {
    client?.release();
  }
}
router.delete('/:id', authenticateToken, authorize('users:manage'), deleteAdminProperty);
module.exports = { router, deleteAdminProperty, propertyLinksQuery };

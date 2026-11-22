const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { current } = require('./permit-compliance');
const { propertyLinksQuery } = require('./admin-properties.routes');

const validId = value => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
const validStatus = value => ['pending', 'approved', 'rejected', 'suspended'].includes(value);
const ownerOnly = (req, res, next) => req.user.role === 'owner' ? next() : res.status(403).json({message:'Only property owners can use this action.'});
const paused = property => [true, 'true'].includes(property.owner_deactivated);
const publicProperty = property => ({id:property.id,name:property.name,status:property.status,owner_deactivated:paused(property)});

async function linkedCounts(db, id) {
  const counts = (await db.query(propertyLinksQuery, [id])).rows[0].linked_record_counts;
  const extra = (await db.query(`SELECT
    (SELECT COUNT(*) FROM property_permit_events WHERE property_id=$1) +
      (SELECT COUNT(*) FROM property_permit_submissions WHERE property_id=$1) AS permit_history,
    (SELECT COUNT(*) FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id WHERE r.boarding_house_id=$1) AS maintenance,
    (SELECT COUNT(*) FROM room_utility_bills u JOIN rooms r ON r.id=u.room_id WHERE r.boarding_house_id=$1) AS utility_bills`, [id])).rows[0];
  return {...counts,...await require('../property-team/linked-records').propertyCounts(db,id),'permit review history':Number(extra.permit_history),'maintenance records':Number(extra.maintenance),'utility bills':Number(extra.utility_bills)};
}
const hasLinks = counts => Object.values(counts).some(count => Number(count) > 0);
const conflict = (res, property) => res.status(409).json({code:'PROPERTY_CHANGED',message:'This property changed. Close this card and try again.',property:publicProperty(property)});

module.exports = function ownerPropertyLifecycle(db) {
  const router = express.Router();
  router.use(authenticateToken, authorize('boarding_houses:update_own'), ownerOnly);
  router.get('/:id/deletion-check', async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({message:'Invalid property.'});
    try {
      const property = (await db.query('SELECT * FROM boarding_houses WHERE id=$1 AND owner_id=$2', [Number(req.params.id),req.user.sub])).rows[0];
      if (!property) return res.status(404).json({message:'Property not found in your account.'});
      const counts = await linkedCounts(db, property.id);
      res.set('Cache-Control','no-store').json({property:publicProperty(property),canDelete:!hasLinks(counts),linkedRecordCounts:counts});
    } catch {
      res.status(503).json({message:'Could not check linked records. Nothing was deleted. Please retry.'});
    }
  });
  router.post('/:id/availability', async (req, res) => {
    const {active,expectedStatus,expectedOwnerDeactivated,confirmChange} = req.body || {};
    if (!validId(req.params.id) || typeof active !== 'boolean' || !validStatus(expectedStatus) || typeof expectedOwnerDeactivated !== 'boolean' || confirmChange !== true)
      return res.status(400).json({message:'Review and confirm the property availability change.'});
    let client;
    try {
      client = await db.connect(); await client.query('BEGIN');
      const property = (await client.query('SELECT * FROM boarding_houses WHERE id=$1 AND owner_id=$2 FOR UPDATE',[Number(req.params.id),req.user.sub])).rows[0];
      if (!property) { await client.query('ROLLBACK'); return res.status(404).json({message:'Property not found in your account.'}); }
      if (property.status !== expectedStatus || paused(property) !== expectedOwnerDeactivated) { await client.query('ROLLBACK'); return conflict(res,property); }
      if (active && (property.status !== 'approved' || !current(property))) {
        await client.query('ROLLBACK');
        return res.status(409).json({message:property.status !== 'approved' ? 'Admin approval is required before reactivating this property.' : 'A verified current permit is required before reactivating this property.'});
      }
      const updated = (await client.query('UPDATE boarding_houses SET owner_deactivated=$1,owner_deactivated_at=CASE WHEN $1 THEN NOW() ELSE NULL END,updated_at=NOW() WHERE id=$2 AND owner_id=$3 RETURNING *',[!active,property.id,req.user.sub])).rows[0];
      await client.query('COMMIT'); res.json(updated);
    } catch {
      if(client)await client.query('ROLLBACK').catch(()=>{});
      res.status(503).json({message:'Could not confirm the availability change. Refresh before retrying.'});
    } finally { client?.release(); }
  });
  async function deleteProperty(req, res) {
    if(req.user.role !== 'owner')return res.status(403).json({message:'Only property owners can use this action.'});
    const {confirmDeletion,expectedStatus,expectedOwnerDeactivated} = req.body || {};
    if (!validId(req.params.id) || confirmDeletion !== true || !validStatus(expectedStatus) || typeof expectedOwnerDeactivated !== 'boolean')
      return res.status(400).json({message:'Check the property and explicitly confirm deletion.'});
    let client;
    try {
      client = await db.connect(); await client.query('BEGIN');
      // The parent lock prevents a new room from being inserted between checking and deleting.
      const property = (await client.query('SELECT * FROM boarding_houses WHERE id=$1 AND owner_id=$2 FOR UPDATE',[Number(req.params.id),req.user.sub])).rows[0];
      if(!property){await client.query('ROLLBACK');return res.status(404).json({message:'Property not found in your account.'});}
      if(property.status!==expectedStatus || paused(property)!==expectedOwnerDeactivated){await client.query('ROLLBACK');return conflict(res,property);}
      const counts=await linkedCounts(client,property.id);
      if(hasLinks(counts)){
        await client.query('ROLLBACK');
        return res.status(409).json({code:'PROPERTY_HAS_LINKED_RECORDS',message:'This property has rooms or linked history and cannot be deleted. Deactivate it to preserve these records.',property:publicProperty(property),canDelete:false,linkedRecordCounts:counts});
      }
      const result=await client.query('DELETE FROM boarding_houses WHERE id=$1 AND owner_id=$2 RETURNING id',[property.id,req.user.sub]);
      if(result.rows.length!==1)throw Error('Property changed during deletion.');
      await client.query('COMMIT');res.status(204).end();
    } catch(error) {
      if(client)await client.query('ROLLBACK').catch(()=>{});
      res.status(['23503','23001'].includes(error.code)?409:503).json({message:['23503','23001'].includes(error.code)?'Linked history prevents deletion. Deactivate this property instead. Nothing was deleted.':'Could not confirm deletion. Refresh before retrying.'});
    } finally {client?.release();}
  }
  return {router,deleteProperty};
};

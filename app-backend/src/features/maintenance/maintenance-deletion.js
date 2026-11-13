const { positiveId } = require('../payments/payment-fields');
const closed = new Set(['cancelled', 'declined', 'resolved']);

module.exports = db => async (req, res) => {
  if (!['owner','tenant'].includes(req.user.role)) return res.status(403).json({message:'Only tenants and property owners can delete their finished maintenance requests.'});
  const {confirmDeletion, expectedVersion, expectedStatus} = req.body || {};
  if (!positiveId(req.params.id) || confirmDeletion !== true || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !closed.has(expectedStatus))
    return res.status(400).json({message:'Review and confirm a cancelled, declined or resolved request before deleting it.'});
  let client;
  try {
    client = await db.connect(); await client.query('BEGIN');
    const reject = async (status,message) => { await client.query('ROLLBACK'); return res.status(status).json({message}); };
    const request = (await client.query(`SELECT m.id,m.status,m.version FROM maintenance_requests m
      JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE m.id=$1 AND ${req.user.role === 'tenant' ? 'm.tenant_id' : 'bh.owner_id'}=$2 FOR UPDATE OF m,bh`,[Number(req.params.id),req.user.sub])).rows[0];
    if (!request) return await reject(404,'Maintenance request was not found in your account.');
    if (!closed.has(request.status)) return await reject(409,'Pending and in-progress maintenance requests cannot be deleted.');
    if (request.version !== expectedVersion || request.status !== expectedStatus)
      return await reject(409,'This request changed. Refresh its details before deleting it.');
    // Explicitly remove only this request's dependants; property/lease/payment records stay intact.
    await client.query('DELETE FROM maintenance_request_photos WHERE request_id=$1',[request.id]);
    await client.query('DELETE FROM maintenance_request_events WHERE request_id=$1',[request.id]);
    const deleted = await client.query('DELETE FROM maintenance_requests WHERE id=$1 AND version=$2 AND status=$3 RETURNING id',[request.id,expectedVersion,expectedStatus]);
    if (deleted.rowCount !== 1) throw Error('Maintenance deletion count mismatch');
    await client.query('COMMIT'); res.json({deletedId:request.id});
  } catch(error) {
    if (client) await client.query('ROLLBACK').catch(()=>{});
    res.status(error.code === '23503' ? 409 : 500).json({message:error.code === '23503' ? 'This request has linked records that prevent deletion. Nothing was deleted.' : 'Could not delete this maintenance request. Nothing was deleted.'});
  } finally { client?.release(); }
};

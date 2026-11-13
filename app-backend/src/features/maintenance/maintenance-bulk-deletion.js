const { positiveId } = require('../payments/payment-fields');
const closed = new Set(['cancelled', 'declined', 'resolved']);

module.exports = db => async (req, res) => {
  if (!['owner', 'tenant'].includes(req.user.role))
    return res.status(403).json({ message: 'Only tenants and property owners can delete their finished requests.' });
  const { confirmDeletion, records } = req.body || {};
  if (confirmDeletion !== true || !Array.isArray(records) || !records.length || records.length > 100 ||
      records.some(row => !row || !positiveId(row.id) || !Number.isSafeInteger(row.expectedVersion) || row.expectedVersion < 1 || !closed.has(row.expectedStatus)) ||
      new Set(records.map(row => Number(row.id))).size !== records.length)
    return res.status(400).json({ message: 'Select up to 100 resolved, declined or cancelled requests and confirm deletion.' });
  const ids = records.map(row => Number(row.id)).sort((a,b) => a-b);
  const expected = new Map(records.map(row => [Number(row.id), row]));
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
    const { rows } = await client.query(`SELECT m.id,m.status,m.version FROM maintenance_requests m
      JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE m.id=ANY($1::bigint[]) AND ${req.user.role === 'tenant' ? 'm.tenant_id' : 'bh.owner_id'}=$2
      ORDER BY m.id FOR UPDATE OF m,bh`, [ids,req.user.sub]);
    if (rows.length !== ids.length)
      return await reject(404, 'One or more requests were not found in your account. Nothing was deleted.');
    if (rows.some(row => !closed.has(row.status)))
      return await reject(409, 'Pending and in-progress requests cannot be deleted. Nothing was deleted.');
    if (rows.some(row => row.version !== expected.get(Number(row.id)).expectedVersion || row.status !== expected.get(Number(row.id)).expectedStatus))
      return await reject(409, 'One or more requests changed. Review the selection again. Nothing was deleted.');
    await client.query('DELETE FROM maintenance_request_photos WHERE request_id=ANY($1::bigint[])', [ids]);
    await client.query('DELETE FROM maintenance_request_events WHERE request_id=ANY($1::bigint[])', [ids]);
    const deleted = await client.query('DELETE FROM maintenance_requests WHERE id=ANY($1::bigint[]) RETURNING id', [ids]);
    if (deleted.rowCount !== ids.length) throw Error('Maintenance deletion count mismatch');
    await client.query('COMMIT');
    res.json({ deletedIds: deleted.rows.map(row => Number(row.id)) });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(error.code === '23503' ? 409 : 500).json({ message: 'Could not delete the selected requests. Nothing was deleted.' });
  } finally { client?.release(); }
};

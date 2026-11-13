const { positiveId } = require('../payments/payment-fields');

// Explicit, tenant-scoped deletion of final requests only. Never cascade leases
// or financial history. Match the inventory-first lock order of owner actions.
module.exports = db => async (req, res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({message:'Only tenants can delete their own booking requests.'});
  const records = req.params.id ? [{id:req.params.id,expectedStatus:req.body?.expectedStatus}] : req.body?.bookings;
  if (req.body?.confirmDeletion !== true || !Array.isArray(records) || !records.length || records.length > 100 ||
    records.some(record => !record || !positiveId(record.id) || !['cancelled','rejected'].includes(record.expectedStatus)) ||
    new Set(records.map(record => Number(record.id))).size !== records.length)
    return res.status(400).json({message:'Confirm deletion of up to 100 cancelled or declined bookings.'});
  const ids=records.map(record=>Number(record.id)).sort((a,b)=>a-b), expected=new Map(records.map(record=>[Number(record.id),record.expectedStatus]));
  let client;
  try {
    client=await db.connect();await client.query('BEGIN');
    const reject=async(code,message)=>{await client.query('ROLLBACK');return res.status(code).json({message});};
    const scoped=(await client.query('SELECT id,room_id FROM bookings WHERE id=ANY($1::bigint[]) AND tenant_id=$2',[ids,req.user.sub])).rows;
    if(scoped.length!==ids.length)return await reject(404,'Some bookings were not found in your account. Nothing was deleted.');
    const roomIds=[...new Set(scoped.map(record=>Number(record.room_id)))].sort((a,b)=>a-b);
    await client.query('SELECT id FROM rooms WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[roomIds]);
    const locked=(await client.query('SELECT * FROM bookings WHERE id=ANY($1::bigint[]) AND tenant_id=$2 ORDER BY id FOR UPDATE',[ids,req.user.sub])).rows;
    if(locked.length!==ids.length || locked.some(record=>!roomIds.includes(Number(record.room_id)) || record.status!==expected.get(Number(record.id))))
      return await reject(409,'A booking changed. Refresh and review it again. Nothing was deleted.');
    if(locked.some(b=>Number(b.reservation_fee_cents)>0))return await reject(409,'Reservation agreements and financial history are preserved.');
    const linked=(await client.query(`SELECT EXISTS(SELECT 1 FROM leases WHERE booking_id=ANY($1::bigint[]))
      OR EXISTS(SELECT 1 FROM payments WHERE booking_id=ANY($1::bigint[])) AS protected`,[ids])).rows[0];
    if(!linked || linked.protected)return await reject(409,'A selected booking has lease or payment history and cannot be deleted. No bookings were deleted.');
    const removed=await client.query("DELETE FROM bookings WHERE id=ANY($1::bigint[]) AND tenant_id=$2 AND status IN ('cancelled','rejected') RETURNING id",[ids,req.user.sub]);
    if(removed.rowCount!==ids.length)throw Error('Deletion count mismatch');
    await client.query('COMMIT');res.json({deletedIds:ids});
  } catch(error) {
    if(client)await client.query('ROLLBACK');
    res.status(error.code==='23503'?409:500).json({message:error.code==='23503'?'A booking has linked records and cannot be deleted. Nothing was deleted.':'Could not delete bookings. No changes were saved.'});
  } finally {client?.release();}
};

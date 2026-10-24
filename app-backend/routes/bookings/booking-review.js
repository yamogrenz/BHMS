const { positiveId } = require('../payments/payment-fields');

// Reviewing a request and creating its lease must share the inventory lock with
// cancellation: a late confirmation must never create an active cancelled lease.
module.exports = db => async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({message:'Invalid booking id.'});
  const {status,notes}=req.body;
  if (notes !== undefined && (typeof notes!=='string' || notes.length>3000)) return res.status(400).json({message:'Notes must contain at most 3000 characters.'});
  let client;
  try {
    client=await db.connect();await client.query('BEGIN');
    const reject=async(code,message)=>{await client.query('ROLLBACK');return res.status(code).json({message});};
    const values=[Number(req.params.id),req.user.sub,req.user.role==='admin'];
    const room=(await client.query(`SELECT r.id FROM rooms r JOIN bookings b ON b.room_id=r.id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND ($3::boolean OR bh.owner_id=$2)
      FOR UPDATE OF r,bh`,values)).rows[0];
    if(!room)return await reject(404,'Booking not found in your permitted properties.');
    const booking=(await client.query(`SELECT b.* FROM bookings b JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND ($3::boolean OR bh.owner_id=$2)
      FOR UPDATE OF b`,values)).rows[0];
    if(!booking || Number(booking.room_id)!==Number(room.id) || booking.status!=='pending')return await reject(409,'This booking changed before the action was saved. Refresh the record before continuing.');
    const updated=await client.query("UPDATE bookings SET status=$2,notes=COALESCE($3,notes),updated_at=NOW() WHERE id=$1 AND status='pending' RETURNING *",[booking.id,status,notes??null]);
    if(updated.rowCount!==1)throw Error('Review count mismatch');
    if(status==='confirmed')await client.query(`INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate)
      SELECT b.id,b.tenant_id,bh.owner_id,b.room_id,b.move_in_date,b.move_out_date,b.monthly_rate FROM bookings b
      JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.id=$1 AND b.status='confirmed' ON CONFLICT(booking_id) DO NOTHING`,[booking.id]);
    await client.query('COMMIT');res.json(updated.rows[0]);
  }catch{if(client)await client.query('ROLLBACK');res.status(500).json({message:'Could not review this booking. No changes were saved.'});}finally{client?.release();}
};

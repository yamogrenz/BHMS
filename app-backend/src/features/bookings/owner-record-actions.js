const {listedSql:eligibleSql}=require('../properties/permit-compliance');
const { positiveId } = require('../payments/payment-fields');
const {occupancyJoin,occupancyFields}=require('../rooms/room-occupancy');
const unleasedReservationSlots=require('../rooms/unleased-reservations');

// A whole selection succeeds or none of it does. Never cascade billing history.
module.exports = (db, action) => async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({message:'Only the property owner can manage these records.'});
  const {bookings,confirmAction,status}=req.body || {};
  let reason = null;
  try { if (action === 'review' && status === 'rejected') reason = require('./decline-reason')(req.body); }
  catch (error) { return res.status(error.status).json({message:error.message}); }
  const allowed=action==='delete' ? ['rejected','cancelled'] : ['pending'];
  if(confirmAction!==true || !Array.isArray(bookings) || !bookings.length || bookings.length>100 ||
    bookings.some(record=>!record || !positiveId(record.id) || !allowed.includes(record.expectedStatus)) ||
    new Set(bookings.map(record=>Number(record.id))).size!==bookings.length ||
    (action==='review' && !['confirmed','rejected'].includes(status)))
    return res.status(400).json({message:action==='delete'?'Confirm deletion of up to 100 declined or cancelled bookings.':'Confirm review of up to 100 pending bookings.'});
  const ids=bookings.map(record=>Number(record.id)).sort((a,b)=>a-b);
  const expected=new Map(bookings.map(record=>[Number(record.id),record.expectedStatus]));
  let client;
  try {
    client=await db.connect();await client.query('BEGIN');
    const reject=async(code,message)=>{await client.query('ROLLBACK');return res.status(code).json({message});};
    // Same inventory-first lock order as single review and cancellation.
    const scope=(await client.query(`SELECT b.id,b.room_id,${eligibleSql()} AS permit_current FROM bookings b JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=ANY($1::bigint[]) AND bh.owner_id=$2`,[ids,req.user.sub])).rows;
    if(scope.length!==ids.length)return await reject(404,'Some bookings were not found in your properties. Nothing was changed.');
    const roomIds=[...new Set(scope.map(record=>Number(record.room_id)))].sort((a,b)=>a-b);
    await client.query('SELECT id FROM rooms WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[roomIds]);
    const records=(await client.query(`SELECT b.*,${eligibleSql()} AS permit_current FROM bookings b JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=ANY($1::bigint[]) AND bh.owner_id=$2
      ORDER BY b.id FOR UPDATE OF b,bh`,[ids,req.user.sub])).rows;
    if(records.length!==ids.length || records.some(record=>!roomIds.includes(Number(record.room_id)) || record.status!==expected.get(Number(record.id))))
      return await reject(409,'A selected booking changed. Refresh and review it again. Nothing was changed.');
    if(action==='delete') {
      if(records.some(record=>Number(record.reservation_fee_cents)>0))return await reject(409,'Reservation agreements and their audit history are preserved.');
      const linked=(await client.query(`SELECT EXISTS(SELECT 1 FROM leases WHERE booking_id=ANY($1::bigint[]))
        OR EXISTS(SELECT 1 FROM payments WHERE booking_id=ANY($1::bigint[])) AS protected`,[ids])).rows[0];
      if(linked?.protected)return await reject(409,'Cannot delete these bookings: a selected record has linked lease or payment history. Keep that record for your records; no bookings were deleted.');
      const result=await client.query("DELETE FROM bookings WHERE id=ANY($1::bigint[]) AND status IN ('rejected','cancelled') RETURNING id",[ids]);
      if(result.rowCount!==ids.length)throw Error('Delete count mismatch');
      await client.query('COMMIT');return res.json({deletedIds:ids});
    }
    if(status==='confirmed'&&records.some(p=>p.permit_current===false))return await reject(409,'These properties are not accepting new bookings. Check their availability and current permits.');
    if(records.some(record=>record.stay_type==='transient')){
      if(records.length!==1)return await reject(409,'Review transient stays one at a time so their dates and deposit can be checked.');
      const b=records[0];let row;
      if(status==='confirmed')row=await require('./transient-stays').accept(client,b,req.user);
      else{row=(await client.query("UPDATE bookings SET status='rejected',reservation_state='cancelled',decline_reason=$2,updated_at=NOW() WHERE id=$1 RETURNING *",[b.id,reason])).rows[0];await require('./reservation-payments').audit(client,b.id,req.user.sub,'request_declined',reason);}
      await client.query('COMMIT');return res.json({bookings:[row],autoDeclinedIds:[]});
    }
    if(status==='confirmed') {
      if(records.some(record=>!Number.isSafeInteger(Number(record.number_of_occupants)) || Number(record.number_of_occupants)<1))
        return await reject(409,'A selected booking has an invalid occupant count. Refresh and review it again. Nothing was changed.');
      const inventory=(await client.query(`SELECT r.id,r.status,r.capacity,${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=ANY($1::bigint[])`,[roomIds])).rows;
      if(inventory.length!==roomIds.length || inventory.some(room=>room.status!=='available' ||
        records.filter(record=>Number(record.room_id)===Number(room.id)).reduce((total,record)=>total+Number(record.number_of_occupants),0)>Number(room.available_slots)))
        return await reject(409,'There are not enough available slots for this selection. The requests remain pending. Nothing was changed.');
      for(const room of inventory) {
        const requested=records.filter(record=>Number(record.room_id)===Number(room.id));
        const start=requested.reduce((date,record)=>new Date(record.move_in_date)<new Date(date)?record.move_in_date:date,requested[0].move_in_date);
        const end=requested.some(record=>!record.move_out_date)?null:requested.reduce((date,record)=>new Date(record.move_out_date)>new Date(date)?record.move_out_date:date,requested[0].move_out_date);
        const reserved=await unleasedReservationSlots(client,room.id,start,end);
        const occupants=requested.reduce((total,record)=>total+Number(record.number_of_occupants),0), available=Number(room.available_slots);
        if(room.available_slots==null || !Number.isSafeInteger(available) || reserved===null || !Number.isSafeInteger(occupants) || occupants<1 || occupants>available-reserved)
          return await reject(409,'There are not enough available slots for this selection after accepted reservations. The requests remain pending. Nothing was changed.');
      }
      const linked=(await client.query('SELECT 1 FROM leases WHERE booking_id=ANY($1::bigint[]) LIMIT 1',[ids])).rows;
      if(linked.length)return await reject(409,'A selected pending booking already has a lease. Resolve it first. Nothing was changed.');
    }
    if(status==='confirmed'&&records.some(record=>Number(record.reservation_fee_cents)>0)){
      if(records.length!==1)return await reject(409,'Accept fee-enabled reservations one at a time to review their payment terms.');
      const account=(await client.query('SELECT status AS property_status,gcash_account_name,gcash_number FROM boarding_houses WHERE id=(SELECT boarding_house_id FROM rooms WHERE id=$1)',[records[0].room_id])).rows[0]||{};
      const row=await require('./reservation-payments').acceptLocked(client,{...records[0],...account,owner_id:req.user.sub});
      await client.query('COMMIT');return res.json({bookings:[row],autoDeclinedIds:[]});
    }
    const updated=await client.query("UPDATE bookings SET status=$2,decline_reason=$3,updated_at=NOW() WHERE id=ANY($1::bigint[]) AND status='pending' RETURNING id,status,decline_reason",[ids,status,reason]);
    if(updated.rowCount!==ids.length)throw Error('Review count mismatch');
    if(status==='rejected')for(const booking of records.filter(record=>Number(record.reservation_fee_cents)>0)){await client.query("UPDATE bookings SET reservation_state='cancelled' WHERE id=$1",[booking.id]);await require('./reservation-payments').audit(client,booking.id,req.user.sub,'request_declined',reason);}
    if(status==='confirmed')await client.query(`INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate)
      SELECT b.id,b.tenant_id,bh.owner_id,b.room_id,b.move_in_date,b.move_out_date,b.monthly_rate FROM bookings b
      JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.id=ANY($1::bigint[]) AND b.status='confirmed' ON CONFLICT(booking_id) DO NOTHING`,[ids]);
    await client.query('COMMIT');res.json({bookings:updated.rows,autoDeclinedIds:[]});
  }catch(error){
    if(client)await client.query('ROLLBACK');
    res.status(error.status||(error.code==='23503'?409:500)).json({message:error.status?error.message:error.code==='23503'?'Cannot delete a booking with linked records. No bookings were deleted.':'Could not save the selected action. No changes were saved.'});
  }finally{client?.release();}
};

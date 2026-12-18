const { ownerActiveSql }=require('../properties/property-availability');
const { positiveId } = require('../payments/payment-fields');
const { occupancyJoin, occupancyFields } = require('../rooms/room-occupancy');
const unleasedReservationSlots = require('../rooms/unleased-reservations');
const { approvalSchedule, createBookingLeases } = require('./booking-rent-schedule');

// Reviewing a request and creating its lease must share the inventory lock with
// cancellation: a late confirmation must never create an active cancelled lease.
module.exports = db => async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({message:'Invalid booking id.'});
  const {status,notes}=req.body;
  let reason = null;
  try { if (status === 'rejected') reason = require('./decline-reason')(req.body); }
  catch (error) { return res.status(error.status).json({message:error.message}); }
  if (notes !== undefined && (typeof notes!=='string' || notes.length>3000)) return res.status(400).json({message:'Notes must contain at most 3000 characters.'});
  let client;
  try {
    client=await db.connect();await client.query('BEGIN');
    const reject=async(code,message)=>{await client.query('ROLLBACK');return res.status(code).json({message});};
    const workspace=req.propertyGrant;
    const values=workspace?[Number(req.params.id),req.user.sub,workspace.propertyId]:[Number(req.params.id),req.user.sub,req.user.role==='admin'];
    const permitted=workspace?`bh.id=$3 AND (bh.owner_id=$2 OR EXISTS(SELECT 1 FROM property_memberships m
      WHERE m.property_id=bh.id AND m.owner_id=bh.owner_id AND m.manager_id=$2 AND m.revoked_at IS NULL
      AND (m.expires_at IS NULL OR m.expires_at>NOW()) AND 'review_bookings'=ANY(m.permissions)))`:'($3::boolean OR bh.owner_id=$2)';
    // Keep the existing room/property inventory lock order for every reviewer.
    const room=(await client.query(`SELECT r.id,r.room_number,bh.status AS property_status,${ownerActiveSql()} AS property_active FROM rooms r JOIN bookings b ON b.room_id=r.id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND ${permitted}
      FOR UPDATE OF r,bh`,values)).rows[0];
    if(!room)return await reject(404,'Booking not found in your permitted properties.');
    if(workspace)await require('../property-team/access').access(client,workspace.propertyId,req.user,'review_bookings',true);
    const commit=async()=>{
      if(workspace)await require('../property-team/access').event(client,workspace.propertyId,req.user.sub,
        status==='confirmed'?'booking_accepted':'booking_declined',null,'Booking '+booking.id,
        {recordId:booking.id,roomNumber:room.room_number});
      await client.query('COMMIT');
    };
    const booking=(await client.query(`SELECT b.*,to_char(b.move_in_date,'YYYY-MM-DD') AS move_in_date,
      to_char(b.move_out_date,'YYYY-MM-DD') AS move_out_date FROM bookings b JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND ${permitted}
      FOR UPDATE OF b`,values)).rows[0];
    if(!booking || Number(booking.room_id)!==Number(room.id) || booking.status!=='pending')return await reject(409,'This booking changed before the action was saved. Refresh the record before continuing.');
    if(status==='confirmed'&&(room.property_status!=='approved'||room.property_active===false))return await reject(409,'Booking approval requires an active, approved property.');
    if(booking.stay_type==='transient'){
      let row;
      if(status==='confirmed')row=await require('./transient-stays').accept(client,booking,req.user);
      else{row=(await client.query("UPDATE bookings SET status='rejected',reservation_state='cancelled',decline_reason=$2,updated_at=NOW() WHERE id=$1 RETURNING *",[booking.id,reason])).rows[0];await require('./reservation-payments').audit(client,booking.id,req.user.sub,'request_declined',reason);}
      await commit();return res.json({...row,autoDeclinedIds:[]});
    }
    const schedule = status === 'confirmed' ? approvalSchedule(req.body, [booking]) : null;
    if(status==='confirmed') {
      // Add lease may consume a slot while this request stays pending. Recheck
      // after the same room lock so approval cannot overbook the remaining slot.
      const inventory=(await client.query(`SELECT r.status,${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`,[room.id])).rows[0];
      const reserved=await unleasedReservationSlots(client,room.id,booking.move_in_date,booking.move_out_date);
      const occupants=Number(booking.number_of_occupants), available=Number(inventory?.available_slots);
      if(!inventory || inventory.status!=='available' || inventory.available_slots==null || !Number.isSafeInteger(available) ||
        reserved===null || !Number.isSafeInteger(occupants) || occupants<1 || occupants>available-reserved)
        return await reject(409,'There are not enough available slots to approve this booking. The request remains pending.');
      const linked=(await client.query('SELECT 1 FROM leases WHERE booking_id=$1 LIMIT 1',[booking.id])).rows;
      if(linked.length)return await reject(409,'This pending booking already has a lease. Resolve it before approving.');
    }
    if(status==='confirmed'&&Number(booking.reservation_fee_cents)>0){
      const account=(await client.query('SELECT owner_id,status AS property_status,gcash_account_name,gcash_number FROM boarding_houses WHERE id=(SELECT boarding_house_id FROM rooms WHERE id=$1)',[room.id])).rows[0]||{};
      const row=await require('./reservation-payments').acceptLocked(client,{...booking,...account},req.user.sub,schedule);
      await commit();return res.json({...row,autoDeclinedIds:[]});
    }
    const updated=await client.query(`UPDATE bookings SET status=$2,notes=COALESCE($3,notes),decline_reason=$4,updated_at=NOW()
      WHERE id=$1 AND status='pending' RETURNING *,to_char(move_in_date,'YYYY-MM-DD') AS move_in_date,
      to_char(move_out_date,'YYYY-MM-DD') AS move_out_date`,[booking.id,status,notes??null,reason]);
    if(updated.rowCount!==1)throw Error('Review count mismatch');
    if(status==='rejected'&&Number(booking.reservation_fee_cents)>0){await client.query("UPDATE bookings SET reservation_state='cancelled' WHERE id=$1",[booking.id]);updated.rows[0].reservation_state='cancelled';await require('./reservation-payments').audit(client,booking.id,req.user.sub,'request_declined',reason);}
    if (schedule) {
      await createBookingLeases(client, [booking.id], schedule);
      updated.rows[0].rent_due_timing = schedule.timing;
      updated.rows[0].rent_due_date = schedule.date;
    }
    // Only the reviewed request changes. Other applicants keep their place pending
    // an explicit review or tenant cancellation, even when the room becomes full.
    await commit();res.json({...updated.rows[0],autoDeclinedIds:[]});
  }catch(error){if(client)await client.query('ROLLBACK');res.status(error.status||500).json({message:error.status?error.message:'Could not review this booking. No changes were saved.'});}finally{client?.release();}
};

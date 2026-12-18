const { ownerActiveSql }=require('../properties/property-availability');
const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const {
  db,
  idParam,
  getRoomWithOwner,
  getBookingWithAccess,
  canAccessBooking,
  isAdmin,
} = require('../../shared/http-helpers');
const router = express.Router();
router.use(require('./reservation.routes'));
router.use(require('./transient.routes'));
const { depositAmount: calculateDeposit } = require('../rooms/deposit-rules');
const ref = () => `BK-${require('node:crypto').randomBytes(12).toString('hex').toUpperCase()}`;
const { positiveId } = require('../payments/payment-fields');
const reviewBooking = require('./booking-review')(db);
const { occupancyJoin, occupancyFields } = require('../rooms/room-occupancy');
const unleasedReservationSlots = require('../rooms/unleased-reservations');
const { validDate } = require('../leases/lease-billing');
const deleteTenantBookings = require('./tenant-deletions')(db);
const tenantArchive = require('./tenant-archive');
router.post('/mine/archive', authenticateToken, tenantArchive.handler(db));
router.post('/mine/deletions', authenticateToken, deleteTenantBookings);
router.post('/owner-cancellations', authenticateToken, require('./owner-cancellations')(db));
router.post('/owner-deletions', authenticateToken, require('./owner-record-actions')(db,'delete'));
router.post('/owner-reviews', authenticateToken, require('./owner-record-actions')(db,'review'));

async function cancelTenantBooking(req, res) {
  if (req.user.role !== 'tenant') return res.status(403).json({ message: 'Only the booking tenant can cancel a request.' });
  if (!positiveId(req.params.id) || req.body?.confirmCancellation !== true)
    return res.status(400).json({ message: 'Review and confirm cancellation of this booking request.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const booking = (await client.query('SELECT b.* FROM bookings b WHERE b.id=$1 AND b.tenant_id=$2 FOR UPDATE OF b', [Number(req.params.id), req.user.sub])).rows[0];
    const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
    if (!booking) return await reject(404, 'Booking request not found in your account.');
    if(Number(booking.reservation_fee_cents)>0)return await reject(409,'Use the reservation cancellation action in booking details.');
    if (booking.status !== 'pending') return await reject(409, 'Only pending requests can be cancelled. This booking has changed; refresh and contact the property owner.');
    const linked = (await client.query(`SELECT EXISTS(SELECT 1 FROM leases WHERE booking_id=$1)
      OR EXISTS(SELECT 1 FROM payments WHERE booking_id=$1 AND payment_status IN ('paid','pending')) AS protected`, [booking.id])).rows[0];
    if (linked?.protected) return await reject(409, 'This request has a lease or payment to resolve. Contact the property owner before cancelling.');
    const result = await client.query("UPDATE bookings SET status='cancelled' WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING *", [booking.id, req.user.sub]);
    if (result.rowCount !== 1) return await reject(409, 'This request changed before cancellation. Refresh and try again.');
    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch {
    if (client) await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not cancel the request. No changes were saved.' });
  } finally { client?.release(); }
}
router.post('/:id/cancel', authenticateToken, cancelTenantBooking);

router.get('/', authenticateToken, async (req, res) => {
  try {
    let query = `SELECT b.*,${req.user.role === 'tenant' ? tenantArchive.fieldsSql() + ',' : ''}r.room_number,r.room_type,bh.name AS boarding_house_name,bh.owner_id,
      ${req.user.role === 'owner' ? require('../property-team/record-activity').managerActivity('booking') + ',' : ''}
      r.capacity,r.status AS room_status,${occupancyFields},
      ${require('./booking-rent-schedule').bookingScheduleFields},
      (SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' ORDER BY i.created_at DESC,i.id DESC LIMIT 1) AS room_thumbnail,
      ARRAY(SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' ORDER BY i.created_at DESC,i.id DESC LIMIT 5) AS room_image_urls,
      COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name,u.email AS tenant_email,u.phone_number AS tenant_phone,
      u.public_id AS tenant_public_id,(SELECT public_id FROM users WHERE id=bh.owner_id) AS owner_public_id,
      u.profile_image AS tenant_profile_image FROM bookings b JOIN rooms r ON r.id=b.room_id ${occupancyJoin}
      LEFT JOIN leases l ON l.booking_id=b.id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=b.tenant_id`;
    let values = [];
    if (!isAdmin(req.user)) {
      query += ' WHERE b.tenant_id=$1 OR bh.owner_id=$1';
      values = [req.user.sub];
    }
    query += ' ORDER BY b.created_at DESC';
    res.json((await db.query(query, values)).rows);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.get('/:id', authenticateToken, async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid booking id.' });
  try {
    const booking = await getBookingWithAccess(id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (!canAccessBooking(req.user, booking))
      return res.status(403).json({ message: 'Not allowed to view this booking.' });
    const tenant = (await db.query('SELECT profile_image FROM users WHERE id=$1', [booking.tenant_id])).rows[0];
    const archive = req.user.role === 'tenant' ? (await db.query(`SELECT ${tenantArchive.fieldsSql()} FROM bookings b WHERE b.id=$1 AND b.tenant_id=$2`, [id,req.user.sub])).rows[0] : {};
    res.json({ ...booking, ...archive, tenant_profile_image: tenant?.profile_image || null });
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/', authenticateToken, authorize('bookings:create'), async (req, res) => {
  const { roomId, moveInDate, moveOutDate, numberOfOccupants = 1, lengthOfStayMonths, isOpenEnded = false, primaryPurpose, notes, houseRulesAccepted } = req.body;
  const openEndedLease = isOpenEnded === true || isOpenEnded === 'true' || lengthOfStayMonths === null || lengthOfStayMonths === '';
  if (!positiveId(roomId) || !validDate(moveInDate))
    return res.status(400).json({ message: 'roomId and moveInDate are required.' });
  let client;
  try {
    const room = await getRoomWithOwner(roomId);
    if(room?.property_owner_deactivated)return res.status(409).json({message:'This property is deactivated and is not accepting new bookings.'});
    if(room?.is_public===false)return res.status(409).json({message:'This room is hidden and is not accepting new booking requests.'});
    if(room?.room_type==='transient')return require('./transient-stays').create(req,res,db);
    if(Number(numberOfOccupants)!==1||!['number','string'].includes(typeof numberOfOccupants))return res.status(400).json({message:'Each monthly booking is for one tenant only.'});
    if (!room || room.boarding_house_status !== 'approved' || room.status !== 'available')
      return res.status(400).json({ message: 'Room is not available for booking.' });
    if (!Number.isInteger(Number(numberOfOccupants)) || Number(numberOfOccupants) < 1 || Number(numberOfOccupants) > room.capacity)
      return res.status(400).json({ message: `Occupants must be a whole number from 1 to ${room.capacity}.` });
    if (!openEndedLease && (!Number.isInteger(Number(lengthOfStayMonths)) || Number(lengthOfStayMonths) < 1))
      return res.status(400).json({ message: 'Choose a valid length of stay.' });
    if (!['student', 'working_professional', 'other'].includes(primaryPurpose))
      return res.status(400).json({ message: 'Choose your primary purpose.' });
    if (!houseRulesAccepted)
      return res.status(400).json({ message: 'You must agree to the property rules before booking.' });
    const calculatedMoveOutDate = openEndedLease ? null : (moveOutDate || (() => {
      const end = new Date(`${moveInDate}T00:00:00.000Z`);
      end.setUTCMonth(end.getUTCMonth() + Number(lengthOfStayMonths));
      return end.toISOString().slice(0, 10);
    })());
    if (calculatedMoveOutDate !== null && (!validDate(calculatedMoveOutDate) || calculatedMoveOutDate <= moveInDate))
      return res.status(400).json({ message: 'Choose a valid move-out date after the move-in date.' });
    client = await db.connect();
    await client.query('BEGIN');
    const reject = async (code, message) => { await client.query('ROLLBACK'); return res.status(code).json({ message }); };
    // Share the inventory lock with confirmation so a request cannot slip into
    // the queue halfway through confirming and declining its competitors.
    const lockedRoom = (await client.query(`SELECT r.*,bh.status AS boarding_house_status,${ownerActiveSql()} AS property_active FROM rooms r
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1 FOR UPDATE OF r,bh`, [Number(roomId)])).rows[0];
    if(lockedRoom?.property_active===false)return await reject(409,'This property is not accepting new bookings. Check its availability.');
    if (!lockedRoom || lockedRoom.is_public===false || lockedRoom.boarding_house_status !== 'approved' || lockedRoom.status !== 'available')
      return await reject(409, 'Room is not available for booking.');
    const { rentalMode } = require('../rooms/monthly-rental');
    if (lockedRoom.room_type === 'transient' ||
        (req.body.rentalMode ?? 'per_slot') !== rentalMode(lockedRoom) ||
        (req.body.quotedRent !== undefined && Number(req.body.quotedRent) !== Number(lockedRoom.monthly_rate)))
      return await reject(409, 'The rental setup or price changed. Reopen the room and review the current terms.');
    if(!require('./reservation-rules').accepted(req.body,lockedRoom))return await reject(409,'Reservation payment terms changed. Reopen the room and accept its current amount and cancellation policy.');
    const inventory = (await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`, [Number(roomId)])).rows[0];
    const reserved = await unleasedReservationSlots(client, Number(roomId), moveInDate, calculatedMoveOutDate);
    const available = Number(inventory?.available_slots);
    if (inventory?.available_slots == null || !Number.isSafeInteger(available) || reserved === null || available-reserved < 1)
      return await reject(409, 'This room has no available slots for a new booking request.');
    const duplicate = await client.query(
      `SELECT 1 FROM bookings WHERE room_id=$1 AND tenant_id=$4 AND status IN ('pending','awaiting_payment','payment_review')
       AND move_in_date < COALESCE($3::date,'infinity') AND COALESCE(move_out_date,'infinity') > $2::date`,
      [Number(roomId), moveInDate, calculatedMoveOutDate, req.user.sub],
    );
    if (duplicate.rowCount)
      return await reject(409, 'You already have a pending booking request for this room and these dates.');
    const r = await client.query(
      `INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,number_of_occupants,length_of_stay_months,primary_purpose,house_rules_accepted,monthly_rate,deposit_amount,notes,deposit_months,whole_room_capacity) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        ref(),
        roomId,
        req.user.sub,
        moveInDate,
        calculatedMoveOutDate,
        1,
        openEndedLease ? null : Number(lengthOfStayMonths),
        primaryPurpose,
        true,
        lockedRoom.monthly_rate,
        lockedRoom.deposit_months == null ? lockedRoom.security_deposit : calculateDeposit(lockedRoom.monthly_rate,lockedRoom.deposit_months),
        notes || null,
        lockedRoom.deposit_months ?? null,
        lockedRoom.whole_room_capacity,
      ],
    );
    if(Number(lockedRoom.reservation_fee_cents)>0){
      const snapshot=(await client.query(`UPDATE bookings SET reservation_fee_cents=$2,reservation_refund_policy=$3,reservation_policy_note=$4,reservation_hold_hours=$5,reservation_terms_accepted_at=NOW(),reservation_state='requested' WHERE id=$1 RETURNING *`,[r.rows[0].id,lockedRoom.reservation_fee_cents,lockedRoom.reservation_refund_policy,lockedRoom.reservation_policy_note,lockedRoom.reservation_hold_hours])).rows[0];
      r.rows[0]=snapshot;
      await require('./reservation-payments').audit(client,snapshot.id,req.user.sub,'terms_accepted','Reservation amount and owner cancellation policy accepted.');
    }
    await client.query('COMMIT');
    res.status(201).json(r.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not submit this booking request. No changes were saved.' });
  } finally {
    client?.release();
  }
});
router.put('/:id', authenticateToken, async (req, res) => {
  if (['owner','admin'].includes(req.user.role) && ['confirmed','rejected'].includes(req.body?.status)) return reviewBooking(req,res);
  if (req.user.role === 'tenant' && req.body?.status === 'cancelled') return cancelTenantBooking(req, res);
  if (req.body?.status === 'cancelled') return res.status(409).json({ message: 'Owners must use End lease in the Leases tab. Booking and payment history are preserved.' });
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid booking id.' });
  try {
    const booking = await getBookingWithAccess(id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    const tenant = Number(booking.tenant_id) === Number(req.user.sub),
      owner = Number(booking.owner_id) === Number(req.user.sub);
    if (!isAdmin(req.user) && !tenant && !owner)
      return res.status(403).json({ message: 'Not allowed to update this booking.' });
    const b = req.body;
    if(Number(booking.reservation_fee_cents)>0)return res.status(409).json({message:'Reservation terms are fixed. Use the actions in booking details, or cancel and submit a new request.'});
    const status = isAdmin(req.user) || owner ? b.status : null;
    if (status && !['confirmed','rejected'].includes(status)) return res.status(409).json({ message:'Use the booking cancellation or lease lifecycle flow to keep booking and lease statuses consistent.' });
    if (tenant && b.status && !['cancelled'].includes(b.status))
      return res.status(403).json({ message: 'Tenants can only cancel their booking.' });
    const r = await db.query(
      `UPDATE bookings SET move_in_date=COALESCE($1,move_in_date),move_out_date=COALESCE($2,move_out_date),number_of_occupants=COALESCE($3,number_of_occupants),notes=COALESCE($4,notes),status=COALESCE($5,status) WHERE id=$6 ${['confirmed','rejected'].includes(status) ? "AND status='pending'" : ''} RETURNING *`,
      [
        tenant ? b.moveInDate : null,
        tenant ? b.moveOutDate : null,
        tenant ? b.numberOfOccupants : null,
        tenant ? b.notes : b.notes,
        status || (tenant ? b.status : null),
        id,
      ],
    );
    if (!r.rowCount) return res.status(409).json({ message: 'This booking changed before the action was saved. Refresh the record before continuing.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.delete('/:id', authenticateToken, async (req, res) => {
  if (req.user.role === 'tenant') return deleteTenantBookings(req,res);
  const id = positiveId(req.params.id) ? Number(req.params.id) : null;
  if (!id) return res.status(400).json({ message: 'Invalid booking id.' });
  try {
    const booking = await getBookingWithAccess(id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (!canAccessBooking(req.user, booking))
      return res
        .status(403)
        .json({ message: 'Only the booking tenant, property owner, or an admin can delete this booking.' });
    res.status(409).json({ message: 'Booking records cannot be permanently deleted. Cancel the booking or terminate its lease instead; booking, lease and payment history must be preserved.' });
  } catch (e) {
    res.status(500).json({ message: 'Could not check this booking. No records were deleted.' });
  }
});
module.exports = router;

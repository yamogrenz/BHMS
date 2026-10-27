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
const ref = () => `BK-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
const { positiveId } = require('../payments/payment-fields');
const reviewBooking = require('./booking-review')(db);
const deleteTenantBookings = require('./tenant-deletions')(db);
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
    let query = `SELECT b.*,r.room_number,r.room_type,bh.name AS boarding_house_name,bh.owner_id,
      (SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' ORDER BY i.created_at DESC,i.id DESC LIMIT 1) AS room_thumbnail,
      ARRAY(SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' ORDER BY i.created_at DESC,i.id DESC LIMIT 5) AS room_image_urls,
      COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name,u.email AS tenant_email,u.phone_number AS tenant_phone FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=b.tenant_id`;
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
    res.json(booking);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/', authenticateToken, authorize('bookings:create'), async (req, res) => {
  const { roomId, moveInDate, moveOutDate, numberOfOccupants = 1, lengthOfStayMonths, isOpenEnded = false, primaryPurpose, notes, houseRulesAccepted } = req.body;
  const openEndedLease = isOpenEnded === true || isOpenEnded === 'true' || lengthOfStayMonths === null || lengthOfStayMonths === '';
  if (!roomId || !moveInDate)
    return res.status(400).json({ message: 'roomId and moveInDate are required.' });
  if (Number(numberOfOccupants) !== 1 || !['number','string'].includes(typeof numberOfOccupants))
    return res.status(400).json({ message: 'Each new booking is for one tenant only.' });
  try {
    const room = await getRoomWithOwner(roomId);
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
    const overlap = await db.query(
      `SELECT 1 FROM bookings WHERE room_id=$1 AND status IN ('pending','confirmed','checked_in') AND move_in_date < COALESCE($3::date,'infinity') AND COALESCE(move_out_date,'infinity') > $2::date`,
      [roomId, moveInDate, calculatedMoveOutDate],
    );
    if (overlap.rowCount)
      return res.status(409).json({ message: 'Room already has an overlapping booking.' });
    const r = await db.query(
      `INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,number_of_occupants,length_of_stay_months,primary_purpose,house_rules_accepted,monthly_rate,deposit_amount,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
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
        room.monthly_rate,
        room.security_deposit,
        notes || null,
      ],
    );
    res.status(201).json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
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

const express = require('express');
const { authenticateToken, authorize } = require('../../auth');
const {
  db,
  idParam,
  getRoomWithOwner,
  getBookingWithAccess,
  canAccessBooking,
  isAdmin,
} = require('../helpers');
const router = express.Router();
const ref = () => `BK-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

router.get('/', authenticateToken, async (req, res) => {
  try {
    let query = `SELECT b.*,r.room_number,bh.name AS boarding_house_name,COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name,u.email AS tenant_email,u.phone_number AS tenant_phone FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users u ON u.id=b.tenant_id`;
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
        numberOfOccupants,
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
    if (tenant && b.status && !['cancelled'].includes(b.status))
      return res.status(403).json({ message: 'Tenants can only cancel their booking.' });
    const r = await db.query(
      `UPDATE bookings SET move_in_date=COALESCE($1,move_in_date),move_out_date=COALESCE($2,move_out_date),number_of_occupants=COALESCE($3,number_of_occupants),notes=COALESCE($4,notes),status=COALESCE($5,status) WHERE id=$6 RETURNING *`,
      [
        tenant ? b.moveInDate : null,
        tenant ? b.moveOutDate : null,
        tenant ? b.numberOfOccupants : null,
        tenant ? b.notes : b.notes,
        status || (tenant ? b.status : null),
        id,
      ],
    );
    if (status === 'confirmed') {
      await db.query(
        `INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate) SELECT b.id,b.tenant_id,bh.owner_id,b.room_id,b.move_in_date,b.move_out_date,b.monthly_rate FROM bookings b JOIN rooms rm ON rm.id=b.room_id JOIN boarding_houses bh ON bh.id=rm.boarding_house_id WHERE b.id=$1 ON CONFLICT (booking_id) DO NOTHING`,
        [id],
      );
    }
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.delete('/:id', authenticateToken, async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid booking id.' });
  try {
    const booking = await getBookingWithAccess(id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (!canAccessBooking(req.user, booking))
      return res
        .status(403)
        .json({ message: 'Only the booking tenant, property owner, or an admin can delete this booking.' });
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM payments WHERE booking_id=$1', [id]);
      await client.query('DELETE FROM leases WHERE booking_id=$1', [id]);
      await client.query('DELETE FROM bookings WHERE id=$1', [id]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    res.status(204).end();
  } catch (e) {
    if (e.code === '23503' && e.constraint?.includes('payment_gateway_attempts')) return res.status(409).json({ message: 'This booking has gateway payments that must be preserved for reconciliation. It cannot be deleted.' });
    res.status(500).json({ message: e.message });
  }
});
module.exports = router;

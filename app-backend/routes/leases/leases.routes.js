const express = require('express');
const { authenticateToken } = require('../../auth');
const { db, isAdmin } = require('../helpers');
const router = express.Router();
// Date-only values must not shift a day when serialized in a different timezone.
const leaseSelect = `SELECT l.*,to_char(l.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(l.end_date, 'YYYY-MM-DD') AS end_date,r.room_number,r.room_type,r.capacity,r.boarding_house_id,
  bh.name AS boarding_house_name,bh.address_line,bh.barangay,bh.municipality,bh.province,
  bh.rules AS property_rules,
  COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name,
  u.email AS tenant_email,u.phone_number AS tenant_phone,
  b.booking_reference,b.status AS booking_status,b.number_of_occupants,
  b.length_of_stay_months,b.primary_purpose,b.house_rules_accepted,b.deposit_amount,b.notes
  FROM leases l JOIN rooms r ON r.id=l.room_id
  JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=l.tenant_id JOIN bookings b ON b.id=l.booking_id`;

router.get('/', authenticateToken, async (req, res) => {
  try {
    const scoped = isAdmin(req.user) ? '' : req.user.role === 'owner'
      ? ' WHERE bh.owner_id=$1' : ' WHERE l.tenant_id=$1';
    res.json((await db.query(`${leaseSelect}${scoped} ORDER BY l.created_at DESC`,
      isAdmin(req.user) ? [] : [req.user.sub])).rows);
  } catch (error) {
    res.status(500).json({ message: 'Could not load leases.' });
  }
});

// End, rather than delete, a lease so booking and payment history remains intact.
router.post('/:id/end', authenticateToken, async (req, res) => {
  if (!isAdmin(req.user) && req.user.role !== 'owner')
    return res.status(403).json({ message: 'Only the property owner can end a lease.' });
  const id = Number(req.params.id);
  if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: 'Invalid lease id.' });
  const endDate = req.body?.endDate;
  if (typeof endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      !Number.isFinite(Date.parse(endDate)) || new Date(endDate).toISOString().slice(0, 10) !== endDate)
    return res.status(400).json({ message: 'Choose a valid lease end date.' });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  if (endDate > today)
    return res.status(400).json({ message: 'The end date cannot be in the future.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const result = await client.query(`SELECT l.*,bh.owner_id AS property_owner_id,
      to_char(l.start_date, 'YYYY-MM-DD') AS start_day,b.status AS booking_status
      FROM leases l JOIN rooms r ON r.id=l.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN bookings b ON b.id=l.booking_id
      WHERE l.id=$1 FOR UPDATE OF r,b,l,bh`, [id]);
    const lease = result.rows[0];
    let failure;
    if (!lease) failure = [404, 'Lease not found.'];
    else if (!isAdmin(req.user) && Number(lease.property_owner_id) !== Number(req.user.sub))
      failure = [403, 'You can only end leases for your own properties.'];
    else if (lease.status !== 'active') failure = [409, 'This lease is no longer active.'];
    else if (endDate < lease.start_day) failure = [400, 'The end date cannot be before the lease start date.'];
    else if (!['confirmed', 'checked_in'].includes(lease.booking_status))
      failure = [409, 'The linked booking is not active. Refresh the lease before continuing.'];
    if (failure) {
      await client.query('ROLLBACK');
      return res.status(failure[0]).json({ message: failure[1] });
    }
    await client.query("UPDATE leases SET status='ended',end_date=$2::date WHERE id=$1", [id, endDate]);
    // Same-day endings retain the planned booking date to respect its strict date constraint.
    await client.query(`UPDATE bookings SET status='completed',
      move_out_date=CASE WHEN $2::date > move_in_date THEN $2::date ELSE move_out_date END
      WHERE id=$1`, [lease.booking_id, endDate]);
    await client.query(`UPDATE rooms SET status='available' WHERE id=$1 AND status='occupied'
      AND NOT EXISTS (SELECT 1 FROM leases WHERE room_id=$1 AND status='active')
      AND NOT EXISTS (SELECT 1 FROM bookings WHERE room_id=$1 AND status IN ('pending','confirmed','checked_in'))`, [lease.room_id]);
    const updated = await client.query(`${leaseSelect} WHERE l.id=$1`, [id]);
    await client.query('COMMIT');
    res.json(updated.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not end the lease. No changes were saved.' });
  } finally {
    client?.release();
  }
});
module.exports = router;

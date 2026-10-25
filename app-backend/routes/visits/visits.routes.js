const express = require('express');
const { authenticateToken, authorize } = require('../../auth');
const { db, idParam, getRoomWithOwner, isAdmin } = require('../helpers');

const router = express.Router();

// Tenant actions are separate from owner approval/deletion permissions.
// Each atomic statement also checks ownership and the current eligible status.
function tenantSelection(req, res, next) {
  if (req.user.role !== 'tenant') return res.status(403).json({ message: 'Only tenants can manage their own visit requests here.' });
  const { ids, confirmAction } = req.body || {};
  if (confirmAction !== true || !Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
    return res.status(400).json({ message: 'Confirm the action and select between 1 and 100 valid visit requests.' });
  }
  req.visitIds = [...new Set(ids)];
  next();
}

router.post('/mine/cancel', authenticateToken, tenantSelection, async (req, res) => {
  try {
    const result = await db.query(
      `UPDATE visit_requests SET status='cancelled'
       WHERE tenant_id=$1 AND id=ANY($2::bigint[]) AND status='pending' RETURNING *`,
      [req.user.sub, req.visitIds],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'No selected pending requests could be cancelled. Refresh and check their status.' });
    res.json(result.rows);
  } catch (error) { res.status(500).json({ message: error.message }); }
});

router.delete('/mine/bulk', authenticateToken, tenantSelection, async (req, res) => {
  try {
    const result = await db.query(
      `DELETE FROM visit_requests WHERE tenant_id=$1 AND id=ANY($2::bigint[])
       AND status IN ('declined','cancelled') RETURNING id`,
      [req.user.sub, req.visitIds],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'Only your declined or cancelled requests can be deleted. Refresh and check their status.' });
    res.json(result.rows);
  } catch (error) { res.status(500).json({ message: error.message }); }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    let query = `SELECT vr.*, r.room_number, r.room_type, bh.id AS boarding_house_id, bh.name AS boarding_house_name,
      COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name, u.email AS tenant_email,
      COALESCE(NULLIF(TRIM(owner.full_name), ''), owner.email) AS owner_name, owner.email AS owner_email
      FROM visit_requests vr
      JOIN rooms r ON r.id = vr.room_id
      JOIN boarding_houses bh ON bh.id = r.boarding_house_id
      JOIN users u ON u.id = vr.tenant_id
      JOIN users owner ON owner.id = bh.owner_id`;
    const values = [];
    if (req.user.role === 'tenant') {
      query += ' WHERE vr.tenant_id = $1';
      values.push(req.user.sub);
    } else if (req.user.role === 'owner') {
      query += ' WHERE bh.owner_id = $1';
      values.push(req.user.sub);
    } else if (!isAdmin(req.user)) {
      return res.status(403).json({ message: 'Only tenants, owners, and admins can view visit requests.' });
    }
    query += ' ORDER BY vr.created_at DESC';
    res.json((await db.query(query, values)).rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.patch('/status', authenticateToken, authorize('bookings:update_for_own_houses'), async (req, res) => {
  const { ids, status } = req.body;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1) ||
      !['approved', 'declined'].includes(status)) {
    return res.status(400).json({ message: 'Select up to 100 valid requests and choose approved or declined.' });
  }
  try {
    const result = await db.query(
      `UPDATE visit_requests vr SET status=$1
       FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       WHERE vr.room_id=r.id AND vr.id=ANY($2::bigint[]) AND vr.status='pending'
         AND ($3::boolean OR bh.owner_id=$4)
       RETURNING vr.*`,
      [status, ids, isAdmin(req.user), req.user.sub],
    );
    if (!result.rowCount) {
      return res.status(409).json({ message: 'No pending requests could be updated. Refresh and check the selected requests.' });
    }
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.delete('/bulk', authenticateToken, authorize('bookings:update_for_own_houses'), async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    return res.status(400).json({ message: 'Select between 1 and 100 valid visit requests to delete.' });
  }
  try {
    const result = await db.query(
      `DELETE FROM visit_requests vr
       USING rooms r, boarding_houses bh
       WHERE vr.room_id=r.id AND bh.id=r.boarding_house_id AND vr.id=ANY($1::bigint[])
         AND ($2::boolean OR bh.owner_id=$3)
       RETURNING vr.id`,
      [[...new Set(ids)], isAdmin(req.user), req.user.sub],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'No selected visit requests could be deleted. Refresh and check the selected requests.' });
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.post('/', authenticateToken, authorize('bookings:create'), async (req, res) => {
  const roomId = idParam(req.body.roomId);
  const preferredVisitDate = typeof req.body.preferredVisitDate === 'string' ? req.body.preferredVisitDate : null;
  const preferredVisitTime = typeof req.body.preferredVisitTime === 'string' ? req.body.preferredVisitTime : null;
  const message = typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 1000) : null;
  if (!roomId) return res.status(400).json({ message: 'A valid room is required.' });
  if (!preferredVisitDate || !/^\d{4}-\d{2}-\d{2}$/.test(preferredVisitDate))
    return res.status(400).json({ message: 'Choose a preferred visit date.' });
  if (!preferredVisitTime || !/^\d{2}:\d{2}/.test(preferredVisitTime))
    return res.status(400).json({ message: 'Choose a preferred visit time.' });
  try {
    const room = await getRoomWithOwner(roomId);
    if (!room || room.boarding_house_status !== 'approved' || room.status !== 'available') {
      return res.status(400).json({ message: 'This room is not available for a visit request.' });
    }
    const result = await db.query(
      `INSERT INTO visit_requests(room_id, tenant_id, preferred_visit_date, preferred_visit_time, message)
       SELECT $1, $2, $3, $4, $5
       WHERE NOT EXISTS (
         SELECT 1 FROM visit_requests WHERE room_id=$1 AND tenant_id=$2 AND status='pending'
       )
       RETURNING *`,
      [roomId, req.user.sub, preferredVisitDate, preferredVisitTime, message || null],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'You already have a pending visit request for this room.' });
    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;

const {publicRoomSql}=require('../rooms/room-visibility');
const {listedSql:eligibleSql}=require('../properties/permit-compliance');
const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, getRoomWithOwner, isAdmin } = require('../../shared/http-helpers');
const {occupancyJoin,occupancyFields} = require('../rooms/room-occupancy');

const router = express.Router();
const tenantArchive = require('./tenant-archive');
router.post('/mine/archive', authenticateToken, tenantArchive.handler(db));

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

router.patch('/mine/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'tenant') return res.status(403).json({ message: 'Only tenants can edit their own visit requests.' });
  const id = Number(req.params.id), { preferredVisitDate, preferredVisitTime, message, expected } = req.body || {};
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) > 0 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/.test(value);
  if (!Number.isSafeInteger(id) || id < 1 || !validDate(preferredVisitDate) || !validTime(preferredVisitTime) || typeof message !== 'string' || message.length > 1000 ||
      !expected || typeof expected !== 'object' || Array.isArray(expected) ||
      !(expected.preferredVisitDate === null || validDate(expected.preferredVisitDate)) ||
      !(expected.preferredVisitTime === null || validTime(expected.preferredVisitTime)) ||
      !(expected.message === null || typeof expected.message === 'string' && expected.message.length <= 10000)) {
    return res.status(400).json({ message: 'Choose a valid visit date and time, keep your message within 1,000 characters, and refresh the request before editing.' });
  }
  try {
    const result = await db.query(
      `UPDATE visit_requests SET preferred_visit_date=$1, preferred_visit_time=$2, message=$3
       WHERE id=$4 AND tenant_id=$5 AND status='pending'
         AND preferred_visit_date IS NOT DISTINCT FROM $6::date
         AND preferred_visit_time IS NOT DISTINCT FROM $7::time
         AND message IS NOT DISTINCT FROM $8::text
       RETURNING *, to_char(preferred_visit_date, 'YYYY-MM-DD') AS preferred_visit_date`,
      [preferredVisitDate, preferredVisitTime, message.trim() || null, id, req.user.sub, expected.preferredVisitDate, expected.preferredVisitTime, expected.message],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'This request changed or is no longer pending. Close the editor and reopen the refreshed request.' });
    res.json(result.rows[0]);
  } catch (error) { res.status(500).json({ message: error.message }); }
});

router.get('/', authenticateToken, async (req, res) => {
  try {
    // Keep this calendar date out of JavaScript Date/UTC conversion (including in the edit snapshot).
    let query = `SELECT vr.*,${req.user.role==='tenant'?tenantArchive.eligibleSql()+' AS tenant_archive_eligible,':''} to_char(vr.preferred_visit_date, 'YYYY-MM-DD') AS preferred_visit_date,
      r.room_number, r.room_type, bh.id AS boarding_house_id, bh.name AS boarding_house_name, bh.owner_id,
      ARRAY(SELECT i.file_url FROM images i WHERE i.room_id=r.id AND i.image_type='room' ORDER BY i.created_at DESC,i.id DESC LIMIT 5) AS room_image_urls,
      COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name, u.email AS tenant_email,
      COALESCE(NULLIF(TRIM(owner.full_name), ''), owner.email) AS owner_name, owner.email AS owner_email,
      u.public_id AS tenant_public_id,owner.public_id AS owner_public_id,
      u.profile_image AS tenant_profile_image,owner.profile_image AS owner_profile_image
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
         AND ($3::boolean OR bh.owner_id=$4) AND ($1<>'approved' OR (bh.status='approved' AND ${eligibleSql()}))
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
         AND (vr.status IN ('declined','cancelled') OR (
           vr.status='approved'
           AND ((vr.preferred_visit_date + vr.preferred_visit_time) AT TIME ZONE 'Asia/Manila')
             <= NOW() - INTERVAL '24 hours'
         ))
       RETURNING vr.id`,
      [[...new Set(ids)], isAdmin(req.user), req.user.sub],
    );
    if (!result.rowCount) return res.status(409).json({ message: 'Only declined, cancelled, or approved visits at least 24 hours past their preferred visit time can be deleted. Refresh and check the selected requests.' });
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
    if(room?.property_owner_deactivated)return res.status(409).json({message:'This property is deactivated and is not accepting new visit requests.'});
    if(room?.permit_current===false)return res.status(409).json({message:'Visits are paused until the property has a verified current permit.'});
    if (!room || room.is_public===false || room.boarding_house_status !== 'approved' || room.status !== 'available') {
      return res.status(400).json({ message: 'This room is not available for a visit request.' });
    }
    const capacity=(await db.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`,[roomId])).rows[0];
    if(!capacity || Number(capacity.available_slots)<1)return res.status(409).json({message:'This room is fully booked. Join its waitlist for an availability email instead.'});
    const result = await db.query(
      `INSERT INTO visit_requests(room_id, tenant_id, preferred_visit_date, preferred_visit_time, message)
       SELECT $1, $2, $3, $4, $5
       WHERE EXISTS(SELECT 1 FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1 AND bh.status='approved' AND ${eligibleSql()} AND ${publicRoomSql()}) AND NOT EXISTS (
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

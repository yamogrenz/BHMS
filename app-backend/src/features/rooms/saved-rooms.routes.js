const {publicRoomSql}=require('./room-visibility');
const { ownerActiveSql }=require('../properties/property-availability');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { logError } = require('../../shared/security');

module.exports = (db) => {
  const router = express.Router();
  router.use(['/saved', '/:id/saved'], authenticateToken, (req, res, next) =>
    req.user.role === 'tenant'
      ? next()
      : res.status(403).json({ message: 'Only tenants can manage saved rooms.' }),
  );
  const roomId = (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const fail = (res, error) => {
    logError(error);
    return res.status(503).json({ message: 'Saved rooms are temporarily unavailable. Please try again.' });
  };
  router.get('/saved', async (req, res) => {
    try {
      const result = await db.query('SELECT room_id FROM tenant_saved_rooms WHERE tenant_id=$1 ORDER BY created_at DESC, room_id', [req.user.sub]);
      res.json({ roomIds: result.rows.map(row => Number(row.room_id)) });
    } catch (error) { fail(res, error); }
  });
  router.put('/:id/saved', async (req, res) => {
    const id = roomId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid room.' });
    try {
      // Never accept a tenant ID supplied by the browser or expose private listings.
      const result = await db.query(`WITH listed AS (
        SELECT r.id FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE r.id=$1 AND bh.status='approved' AND ${ownerActiveSql()} AND ${publicRoomSql()} AND r.status IN ('available','occupied')
      ), inserted AS (
        INSERT INTO tenant_saved_rooms(tenant_id,room_id)
        SELECT $2,id FROM listed ON CONFLICT DO NOTHING RETURNING room_id
      ) SELECT id FROM listed`, [id, req.user.sub]);
      if (!result.rowCount) return res.status(404).json({ message: 'This room is no longer listed for browsing.' });
      res.json({ roomId: id, saved: true });
    } catch (error) { fail(res, error); }
  });
  router.delete('/:id/saved', async (req, res) => {
    const id = roomId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid room.' });
    try {
      await db.query('DELETE FROM tenant_saved_rooms WHERE room_id=$1 AND tenant_id=$2', [id, req.user.sub]);
      res.json({ roomId: id, saved: false });
    } catch (error) { fail(res, error); }
  });
  return router;
};

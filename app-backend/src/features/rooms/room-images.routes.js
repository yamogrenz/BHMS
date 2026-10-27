const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, getRoomWithOwner, isAdmin } = require('../../shared/http-helpers');
const router = express.Router();
async function owner(req, res, next) {
  const room = await getRoomWithOwner(idParam(req.params.roomId));
  if (!room) return res.status(404).json({ message: 'Room not found.' });
  if (!isAdmin(req.user) && room.owner_id !== Number(req.user.sub))
    return res.status(403).json({ message: 'Not your room.' });
  req.room = room;
  next();
}
router.get('/room/:roomId', async (req, res) => {
  const id = idParam(req.params.roomId);
  if (!id) return res.status(400).json({ message: 'Invalid room id.' });
  try {
    res.json(
      (
        await db.query('SELECT * FROM room_images WHERE room_id=$1 ORDER BY is_primary DESC,id', [
          id,
        ])
      ).rows,
    );
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid image id.' });
  try {
    const r = await db.query('SELECT * FROM room_images WHERE id=$1', [id]);
    if (!r.rowCount) return res.status(404).json({ message: 'Image not found.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post(
  '/room/:roomId',
  authenticateToken,
  authorize('rooms:update_own'),
  owner,
  async (req, res) => {
    if (!req.body.imageUrl) return res.status(400).json({ message: 'imageUrl is required.' });
    try {
      const r = await db.query(
        'INSERT INTO room_images(room_id,image_url,alt_text,is_primary) VALUES($1,$2,$3,$4) RETURNING *',
        [req.room.id, req.body.imageUrl, req.body.altText || null, Boolean(req.body.isPrimary)],
      );
      res.status(201).json(r.rows[0]);
    } catch (e) {
      res.status(500).json({ message: e.message });
    }
  },
);
router.put('/:id', authenticateToken, authorize('rooms:update_own'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid image id.' });
  try {
    const found = await db.query('SELECT room_id FROM room_images WHERE id=$1', [id]);
    if (!found.rowCount) return res.status(404).json({ message: 'Image not found.' });
    const room = await getRoomWithOwner(found.rows[0].room_id);
    if (!isAdmin(req.user) && room.owner_id !== Number(req.user.sub))
      return res.status(403).json({ message: 'Not your room.' });
    const r = await db.query(
      'UPDATE room_images SET image_url=COALESCE($1,image_url),alt_text=COALESCE($2,alt_text),is_primary=COALESCE($3,is_primary) WHERE id=$4 RETURNING *',
      [req.body.imageUrl, req.body.altText, req.body.isPrimary, id],
    );
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.delete('/:id', authenticateToken, authorize('rooms:update_own'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid image id.' });
  try {
    const r = await db.query('SELECT room_id FROM room_images WHERE id=$1', [id]);
    if (!r.rowCount) return res.status(404).json({ message: 'Image not found.' });
    const room = await getRoomWithOwner(r.rows[0].room_id);
    if (!isAdmin(req.user) && room.owner_id !== Number(req.user.sub))
      return res.status(403).json({ message: 'Not your room.' });
    await db.query('DELETE FROM room_images WHERE id=$1', [id]);
    res.status(204).end();
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
module.exports = router;

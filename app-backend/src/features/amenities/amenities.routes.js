const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam } = require('../../shared/http-helpers');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.json((await db.query('SELECT * FROM amenities ORDER BY name')).rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});
router.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid amenity id.' });
  try {
    const r = await db.query('SELECT * FROM amenities WHERE id=$1', [id]);
    if (!r.rowCount) return res.status(404).json({ message: 'Amenity not found.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/', authenticateToken, authorize('amenities:manage'), async (req, res) => {
  if (!req.body.name) return res.status(400).json({ message: 'name is required.' });
  try {
    const r = await db.query('INSERT INTO amenities(name,description) VALUES($1,$2) RETURNING *', [
      req.body.name,
      req.body.description || null,
    ]);
    res.status(201).json(r.rows[0]);
  } catch (e) {
    res
      .status(e.code === '23505' ? 409 : 500)
      .json({ message: e.code === '23505' ? 'Amenity already exists.' : e.message });
  }
});
router.put('/:id', authenticateToken, authorize('amenities:manage'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid amenity id.' });
  try {
    const r = await db.query(
      'UPDATE amenities SET name=COALESCE($1,name),description=COALESCE($2,description) WHERE id=$3 RETURNING *',
      [req.body.name, req.body.description, id],
    );
    if (!r.rowCount) return res.status(404).json({ message: 'Amenity not found.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.delete('/:id', authenticateToken, authorize('amenities:manage'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid amenity id.' });
  try {
    await db.query('DELETE FROM amenities WHERE id=$1', [id]);
    res.status(204).end();
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
module.exports = router;

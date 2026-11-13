const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { validatePhotos } = require('./property-photos');
const router = express.Router();
router.use(authenticateToken, authorize('boarding_houses:create'));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/', async (req, res) => {
  const result = await db.query('SELECT payload,updated_at FROM property_drafts WHERE owner_id=$1', [req.user.sub]);
  res.json(result.rows[0] ?? null);
});
router.put('/', async (req, res) => {
  try {
    const property = {}, permit = {};
    const field = (source, key, max) => {
      const v = source?.[key] ?? '';
      if (typeof v !== 'string' || v.length > max) throw Object.assign(new Error('Check the property draft fields.'), { status: 400 });
      return v;
    };
    for (const [key, max] of Object.entries({name:150,addressLine:500,barangay:100,email:255,contactNumber:30,rules:10000})) property[key] = field(req.body.property, key, max);
    Object.assign(property, { municipality:'Kalibo', province:'Aklan' });
    for (const key of ['issuedDate','expiryDate','permitNumber','plateNumber','permitYear','classification']) permit[key] = field(req.body.permit, key, 100);
    const propertyPhotos = await validatePhotos(req.body.propertyPhotos ?? [], 'Property photos', { required:false });
    const permitPhotos = await validatePhotos(req.body.permitPhotos ?? [], 'Permit photos', { required:false });
    const payload = { property, permit, propertyPhotos, permitPhotos, step:req.body.step === 2 ? 2 : 1 };
    await db.query(`INSERT INTO property_drafts(owner_id,payload) VALUES($1,$2::jsonb)
      ON CONFLICT(owner_id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=NOW()`, [req.user.sub, JSON.stringify(payload)]);
    res.json({ message:'Draft saved. You can continue later from Add property.' });
  } catch (error) { res.status(error.status ?? 500).json({ message:error.status ? error.message : 'Could not save your draft. Your entries are still in this form.' }); }
});
router.delete('/', async (req, res) => {
  await db.query('DELETE FROM property_drafts WHERE owner_id=$1', [req.user.sub]);
  res.status(204).end();
});
module.exports = router;

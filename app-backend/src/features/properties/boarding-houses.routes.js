const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, isHouseOwner, isAdmin } = require('../../shared/http-helpers');

const router = express.Router();
const { router:adminProperties,deleteAdminProperty } = require('./admin-properties.routes.js');
router.use('/manage',adminProperties);

// Public: approved boarding houses only. Owners/admins also see their managed entries.
router.get('/', async (req, res) => {
  const { barangay, minRate, maxRate } = req.query;
  const values = [];
  const filters = ["bh.status = 'approved'"];
  if (barangay) {
    values.push(barangay);
    filters.push(`bh.barangay = $${values.length}`);
  }
  if (minRate) {
    values.push(Number(minRate));
    filters.push(`r.monthly_rate >= $${values.length}`);
  }
  if (maxRate) {
    values.push(Number(maxRate));
    filters.push(`r.monthly_rate <= $${values.length}`);
  }
  try {
    const result = await db.query(
      `SELECT bh.*, MIN(r.monthly_rate) AS lowest_monthly_rate
       FROM boarding_houses bh LEFT JOIN rooms r ON r.boarding_house_id = bh.id
       WHERE ${filters.join(' AND ')} GROUP BY bh.id ORDER BY bh.created_at DESC`,
      values,
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get('/mine', authenticateToken, authorize('boarding_houses:read_own'), async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM boarding_houses WHERE owner_id = $1 ORDER BY created_at DESC',
      [req.user.sub],
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Administrator listing used by the admin dashboard.
router.get('/manage', authenticateToken, authorize('users:manage'), async (req, res) => {
  try {
    const result = await db.query(
      `SELECT bh.*, u.full_name AS owner_name, u.email AS owner_email,u.phone_number AS owner_phone_number,
       (SELECT COUNT(*) FROM rooms r WHERE r.boarding_house_id=bh.id) AS room_count,
       (SELECT COUNT(*) FROM rooms r WHERE r.boarding_house_id=bh.id AND r.status='available') AS available_room_count,
       (SELECT COUNT(*) FROM bookings b JOIN rooms r ON r.id=b.room_id WHERE r.boarding_house_id=bh.id AND b.status='pending') AS pending_booking_count
       FROM boarding_houses bh JOIN users u ON u.id = bh.owner_id
       ORDER BY bh.created_at DESC`,
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid boarding house id.' });
  try {
    const result = await db.query('SELECT * FROM boarding_houses WHERE id = $1 AND status = $2', [
      id,
      'approved',
    ]);
    if (!result.rowCount) return res.status(404).json({ message: 'Boarding house not found.' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.post('/', authenticateToken, authorize('boarding_houses:create'), async (req, res) => {
  const {
    name,
    description,
    addressLine,
    barangay,
    municipality = 'Kalibo',
    province = 'Aklan',
    latitude,
    longitude,
    contactNumber,
    email,
    rules,
    permitImages,
  } = req.body;
  if (!name || !addressLine || !barangay)
    return res.status(400).json({ message: 'name, addressLine, and barangay are required.' });
  if (!Array.isArray(permitImages) || permitImages.length === 0)
    return res.status(400).json({ message: 'At least one business permit photo is required.' });
  if (
    permitImages.length > 5 ||
    permitImages.some(
      (image) =>
        typeof image !== 'string' || !image.startsWith('data:image/') || image.length > 7_000_000,
    )
  )
    return res.status(400).json({
      message: 'Permit photos must be valid images smaller than 5 MB each (maximum 5 photos).',
    });
  try {
    const result = await db.query(
      `INSERT INTO boarding_houses (owner_id, name, description, address_line, barangay, municipality, province, latitude, longitude, contact_number, email, rules, permit_images)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        req.user.sub,
        name,
        description || null,
        addressLine,
        barangay,
        municipality,
        province,
        latitude || null,
        longitude || null,
        contactNumber || null,
        email || null,
        typeof rules === 'string' ? rules.trim() || null : null,
        JSON.stringify(permitImages),
      ],
    );
    const property = result.rows[0];
    for (const image of permitImages) {
      await db.query(
        `INSERT INTO images(owner_id,property_id,image_type,file_url,original_name,mime_type)
         SELECT $1,$2,'property',$3,'property-permit','image/*'
         WHERE NOT EXISTS (SELECT 1 FROM images WHERE property_id=$2 AND file_url=$3)`,
        [req.user.sub, property.id, image],
      );
    }
    res.status(201).json(property);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.put('/:id', authenticateToken, authorize('boarding_houses:update_own'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid boarding house id.' });
  if (!(await isHouseOwner(req.user, id)))
    return res.status(403).json({ message: 'You can only update your own boarding house.' });
  const {
    name,
    description,
    addressLine,
    barangay,
    municipality,
    province,
    latitude,
    longitude,
    contactNumber,
    email,
    rules,
    status,
    permitImages,
  } = req.body;
  const updatingPhotos = permitImages !== undefined;
  if (updatingPhotos && (!Array.isArray(permitImages) || permitImages.length < 1 || permitImages.length > 5 || permitImages.some(image => typeof image !== 'string'))) {
    return res.status(400).json({ message: 'Keep 1–5 property / permit photos.' });
  }
  let client;
  try {
    let photoOwner;
    if (updatingPhotos) {
      client = await db.connect();
      await client.query('BEGIN');
      const current = await client.query('SELECT owner_id, permit_images FROM boarding_houses WHERE id=$1 FOR UPDATE', [id]);
      if (!current.rows.length) throw Object.assign(new Error('Property not found.'), { status: 404 });
      photoOwner = current.rows[0].owner_id;
      if (!isAdmin(req.user) && Number(photoOwner) !== Number(req.user.sub)) throw Object.assign(new Error('You can only update your own boarding house.'), { status: 403 });
      const existing = new Set(current.rows[0].permit_images ?? []);
      const validPhotos = permitImages.every(image => {
        if (existing.has(image)) return true;
        const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
        if (!match || image.length > 7_000_000 || match[2].length % 4 !== 0) return false;
        const bytes = Buffer.from(match[2], 'base64').length;
        return bytes > 0 && bytes <= 5 * 1024 * 1024;
      });
      if (!validPhotos) throw Object.assign(new Error('Add JPG, PNG, or WebP images up to 5 MB each. Existing photos must belong to this property.'), { status: 400 });
    }
    const connection = client ?? db;
    const result = await connection.query(
      `UPDATE boarding_houses SET name=COALESCE($1,name), description=COALESCE($2,description), address_line=COALESCE($3,address_line), barangay=COALESCE($4,barangay), municipality=COALESCE($5,municipality), province=COALESCE($6,province), latitude=COALESCE($7,latitude), longitude=COALESCE($8,longitude), contact_number=COALESCE($9,contact_number), email=COALESCE($10,email), rules=COALESCE($11,rules), status=CASE WHEN $12::text IS NOT NULL AND $13 THEN $12 ELSE status END, permit_images=COALESCE($15::jsonb,permit_images) WHERE id=$14 RETURNING *`,
      [
        name,
        description,
        addressLine,
        barangay,
        municipality,
        province,
        latitude,
        longitude,
        contactNumber,
        email,
        rules,
        status,
        isAdmin(req.user),
        id,
        updatingPhotos ? JSON.stringify(permitImages) : null,
      ],
    );
    if (updatingPhotos) {
      await client.query("DELETE FROM images WHERE property_id=$1 AND image_type='property' AND NOT (file_url=ANY($2::text[]))", [id, permitImages]);
      for (const image of new Set(permitImages)) {
        await client.query(
          `INSERT INTO images(owner_id,property_id,image_type,file_url,original_name,mime_type)
           SELECT $1,$2,'property',$3,'property-photo','image/*'
           WHERE NOT EXISTS (SELECT 1 FROM images WHERE property_id=$2 AND image_type='property' AND file_url=$3)`,
          [photoOwner, id, image],
        );
      }
      await client.query('COMMIT');
    }
    res.json(result.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(error.status ?? 500).json({ message: error.message });
  } finally {
    client?.release();
  }
});

router.delete(
  '/:id',
  authenticateToken,
  authorize('boarding_houses:update_own'),
  async (req, res) => {
    if (isAdmin(req.user)) return deleteAdminProperty(req,res);
    const id = idParam(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid boarding house id.' });
    if (!(await isHouseOwner(req.user, id)))
      return res.status(403).json({ message: 'You can only delete your own boarding house.' });
    try {
      await db.query('DELETE FROM boarding_houses WHERE id = $1', [id]);
      res.status(204).end();
    } catch (error) {
      if (['23503','23001'].includes(error.code) && error.constraint?.startsWith('maintenance_')) return res.status(409).json({message:'This property has maintenance history that must be preserved. Keep the property record instead of deleting it.'});
      res.status(500).json({ message: error.message });
    }
  },
);

router.get('/:id/amenities', async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid boarding house id.' });
  try {
    const result = await db.query(
      'SELECT a.* FROM amenities a JOIN boarding_house_amenities bha ON bha.amenity_id=a.id WHERE bha.boarding_house_id=$1',
      [id],
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.post(
  '/:id/amenities/:amenityId',
  authenticateToken,
  authorize('amenities:update_own'),
  async (req, res) => {
    const id = idParam(req.params.id),
      amenityId = idParam(req.params.amenityId);
    if (!id || !amenityId) return res.status(400).json({ message: 'Invalid id.' });
    if (!(await isHouseOwner(req.user, id)))
      return res.status(403).json({ message: 'Not your boarding house.' });
    try {
      await db.query(
        'INSERT INTO boarding_house_amenities (boarding_house_id, amenity_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [id, amenityId],
      );
      res.status(201).json({ message: 'Amenity added.' });
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  },
);

router.delete(
  '/:id/amenities/:amenityId',
  authenticateToken,
  authorize('amenities:update_own'),
  async (req, res) => {
    const id = idParam(req.params.id),
      amenityId = idParam(req.params.amenityId);
    if (!id || !amenityId) return res.status(400).json({ message: 'Invalid id.' });
    if (!(await isHouseOwner(req.user, id)))
      return res.status(403).json({ message: 'Not your boarding house.' });
    try {
      await db.query(
        'DELETE FROM boarding_house_amenities WHERE boarding_house_id=$1 AND amenity_id=$2',
        [id, amenityId],
      );
      res.status(204).end();
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  },
);

module.exports = router;

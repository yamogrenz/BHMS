const { ownerActiveSql }=require('./property-availability');
const { publicRoomSql } = require('../rooms/room-visibility');
const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, isHouseOwner, isAdmin } = require('../../shared/http-helpers');

const router = express.Router();
router.use(require('./public-discovery.routes')(db));
const { validatePhotos, syncPhotos } = require('./property-photos');
router.use('/draft', require('./property-drafts.routes'));
const { permitDetails: validatePermitDetails } = require('./mayors-permit');
const { router:adminProperties,deleteAdminProperty } = require('./admin-properties.routes.js');
router.use('/manage',adminProperties);
const ownerLifecycle = require('./owner-property-lifecycle')(db);
router.use('/owner',ownerLifecycle.router);
router.use(require('./permit-renewals.routes'));

// Public: approved boarding houses only. Owners/admins also see their managed entries.
router.get('/', async (req, res) => {
  const { barangay, minRate, maxRate } = req.query;
  const { cents } = require('../payments/payment-fields');
  if ([minRate,maxRate].some(value=>value!==undefined&&value!==''&&!Number.isFinite(cents(value))) ||
      (minRate!==undefined&&minRate!==''&&maxRate!==undefined&&maxRate!==''&&cents(minRate)>cents(maxRate)))
    return res.status(400).json({message:'Choose a valid minimum and maximum monthly rate.'});
  const values = [];
  const filters = ["bh.status = 'approved'",ownerActiveSql()];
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
      `SELECT bh.id,bh.name,bh.description,bh.address_line,bh.barangay,bh.municipality,bh.province,bh.latitude,bh.longitude,bh.rules,bh.property_images,bh.status,bh.created_at, MIN(r.monthly_rate) AS lowest_monthly_rate
       FROM boarding_houses bh LEFT JOIN rooms r ON r.boarding_house_id = bh.id
         AND ${publicRoomSql()} AND to_jsonb(r)->>'room_type' IS DISTINCT FROM 'transient'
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
      `SELECT bh.*, u.public_id AS owner_public_id, u.full_name AS owner_name, u.email AS owner_email,u.phone_number AS owner_phone_number,u.profile_image AS owner_profile_image,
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
    const result = await db.query(`SELECT id,name,description,address_line,barangay,municipality,province,latitude,longitude,rules,property_images,status,created_at FROM boarding_houses WHERE id = $1 AND status = $2 AND ${ownerActiveSql('boarding_houses')}`, [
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
  if (req.sessionUser?.onboarding_profile?.applicantType === 'manager')
    return res.status(403).json({message:'An authorized manager joins properties by owner invitation. Ask the legal owner to add the property and invite your account through Property team.'});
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
    permitDetails,
  } = req.body;
  if (!name || !addressLine || !barangay)
    return res.status(400).json({ message: 'name, addressLine, and barangay are required.' });
  let details = null;
  let documents = [];
  let listingPhotos;
  try {
    if (permitDetails != null || (permitImages != null && !(Array.isArray(permitImages) && !permitImages.length))) {
      details = validatePermitDetails(permitDetails);
      documents = await validatePhotos(permitImages, "Mayor's Permit photos");
    }
    listingPhotos = await validatePhotos(req.body.propertyImages, 'Property photos');
  } catch (error) { return res.status(error.status ?? 400).json({ message:error.message }); }
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO boarding_houses (owner_id, name, description, address_line, barangay, municipality, province, latitude, longitude, contact_number, email, rules, permit_images, permit_details, property_images)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb) RETURNING *`,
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
        JSON.stringify(documents),
        details && JSON.stringify(details),
        JSON.stringify(listingPhotos),
      ],
    );
    const property = result.rows[0];
    if (documents.length) await syncPhotos(client, req.user.sub, property.id, documents, 'permit');
    await syncPhotos(client, req.user.sub, property.id, listingPhotos, 'property');
    await client.query('DELETE FROM property_drafts WHERE owner_id=$1', [req.user.sub]);
    await client.query('COMMIT');
    res.status(201).json(property);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ message: error.message });
  } finally {
    client?.release();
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
  if(isAdmin(req.user)&&req.body.status!==undefined)return res.status(409).json({message:'Use the property status action to approve or suspend this property.'});
  const { propertyImages, resubmitForReview, expectedReviewRevision } = req.body;
  if (resubmitForReview !== undefined && typeof resubmitForReview !== 'boolean')
    return res.status(400).json({ message: 'Confirm whether to resubmit the property for review.' });
  if (resubmitForReview && req.user.role !== 'owner')
    return res.status(403).json({ message: 'Only the property owner can resubmit it for review.' });
  if (resubmitForReview && (!Number.isSafeInteger(expectedReviewRevision) || expectedReviewRevision < 0))
    return res.status(400).json({ message: 'Refresh the property before resubmitting it.' });
  const updatingPhotos = permitImages !== undefined || propertyImages !== undefined;
  let client;
  try {
    let photoOwner;
    if (updatingPhotos || resubmitForReview) {
      client = await db.connect();
      await client.query('BEGIN');
      const current = (await client.query(`SELECT owner_id,permit_images,property_images,status,name,address_line,barangay,
        to_jsonb(boarding_houses)->>'permit_workflow_enabled' AS permit_workflow_enabled,
        to_jsonb(boarding_houses)->>'review_revision' AS review_revision FROM boarding_houses WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!current) throw Object.assign(new Error('Property not found.'), { status: 404 });
      photoOwner = current.owner_id;
      if (!isAdmin(req.user) && Number(photoOwner) !== Number(req.user.sub)) throw Object.assign(new Error('You can only update your own boarding house.'), { status: 403 });
      if (resubmitForReview) {
        if (current.status !== 'rejected' || Number(current.review_revision) !== expectedReviewRevision)
          throw Object.assign(new Error('The property review changed. Refresh before resubmitting.'), { status: 409 });
        if (![name ?? current.name, addressLine ?? current.address_line, barangay ?? current.barangay]
          .every(value => typeof value === 'string' && value.trim()))
          throw Object.assign(new Error('Property name, address, and barangay are required.'), { status: 400 });
        if (propertyImages === undefined && !current.property_images?.length)
          throw Object.assign(new Error('Add at least one property photo before resubmitting.'), { status: 400 });
      }
      if(current.permit_workflow_enabled==='true'&&permitImages!==undefined)throw Object.assign(new Error('Submit permit documents through the permit renewal form so admin review and history are preserved.'),{status:409});
      if (permitImages !== undefined) await validatePhotos(permitImages, 'Permit photos', {existing:current.permit_images ?? []});
      if (propertyImages !== undefined) await validatePhotos(propertyImages, 'Property photos', {existing:current.property_images ?? []});
    }
    const connection = client ?? db;
    const result = await connection.query(
      `UPDATE boarding_houses SET name=COALESCE($1,name), description=COALESCE($2,description), address_line=COALESCE($3,address_line), barangay=COALESCE($4,barangay), municipality=COALESCE($5,municipality), province=COALESCE($6,province), latitude=COALESCE($7,latitude), longitude=COALESCE($8,longitude), contact_number=COALESCE($9,contact_number), email=COALESCE($10,email), rules=COALESCE($11,rules), status=CASE WHEN $12::text IS NOT NULL AND $13 THEN $12 ELSE status END, permit_images=COALESCE($15::jsonb,permit_images), property_images=COALESCE($16::jsonb,property_images) WHERE id=$14 RETURNING *`,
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
        permitImages !== undefined ? JSON.stringify(permitImages) : null,
        propertyImages !== undefined ? JSON.stringify(propertyImages) : null,
      ],
    );
    if (client) {
      if (permitImages !== undefined) await syncPhotos(client, photoOwner, id, permitImages, 'permit');
      if (propertyImages !== undefined) await syncPhotos(client, photoOwner, id, propertyImages, 'property');
      if (resubmitForReview) {
        const review = await client.query(`UPDATE boarding_houses SET status='pending',rejection_reason=NULL,
          review_revision=review_revision+1,updated_at=NOW() WHERE id=$1 RETURNING *`, [id]);
        result.rows[0] = review.rows[0];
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
    return ownerLifecycle.deleteProperty(req,res);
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

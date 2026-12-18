const receiving=require('./receiving-accounts');
const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const { splitUtilities, currentTenantsSql } = require('./utility-billing');
const { validReceipt } = require('./receipt-image');
const { validDataImage } = require('../images/image-processing');
const router = express.Router();
const { preparePhotos, photoColumns } = require('./utility-bill-photos');
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticateToken);
const roles = (req, res, next) =>
  ['owner', 'tenant'].includes(req.user.role)
    ? next()
    : res.status(403).json({ message: 'Utilities are available to owners and tenants.' });
router.use(roles);
const chargeSql = `SELECT ${photoColumns} c.id,c.booking_id,c.tenant_id,c.electricity_cents,c.water_cents,
  ((c.electricity_cents+c.water_cents)::numeric/100)::numeric(12,2) AS amount,
  ub.id AS bill_id,to_char(ub.billing_month,'YYYY-MM') AS billing_month,
  ub.electricity_cents AS room_electricity_cents,ub.water_cents AS room_water_cents,ub.tenant_count,ub.created_at,
  r.room_number,bh.name AS boarding_house_name,bh.gcash_account_name,bh.gcash_number,bh.bank_name,bh.bank_account_name,bh.bank_account_number,bh.cash_enabled,bh.preferred_payment_method,
  COALESCE(NULLIF(TRIM(u.full_name),''),u.email) AS tenant_name,
  COALESCE(receipt.payment_status,'unpaid') AS payment_status,receipt.id AS payment_id
  FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id
  JOIN rooms r ON r.id=ub.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=c.tenant_id
  LEFT JOIN LATERAL (SELECT p.id,p.payment_status FROM payments p WHERE p.utility_charge_id=c.id
    ORDER BY CASE WHEN p.payment_status='paid' THEN 0 WHEN p.payment_status='pending' THEN 1 ELSE 2 END,p.id DESC LIMIT 1) receipt ON true`;
router.get('/rooms', async (req, res) => {
  if (req.user.role !== 'owner')
    return res.status(403).json({ message: 'Only owners can issue room bills.' });
  try {
    const rooms = (
      await db.query(
        `SELECT r.id,r.room_number,bh.name AS boarding_house_name,
      COALESCE(t.tenants,'[]'::jsonb) AS tenants FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      LEFT JOIN LATERAL (SELECT jsonb_agg(occupant ORDER BY occupant.tenant_id) AS tenants FROM (
        ${currentTenantsSql.replace('l.room_id=$1', 'l.room_id=r.id')}
      ) occupant) t ON true WHERE bh.owner_id=$1 ORDER BY bh.name,r.room_number`,
        [req.user.sub],
      )
    ).rows;
    res.json(rooms);
  } catch {
    res.status(500).json({ message: 'Could not load current room tenants.' });
  }
});
router.get('/', async (req, res) => {
  try {
    res.json(
      (
        await db.query(
          `${chargeSql} WHERE ${req.user.role === 'owner' ? 'bh.owner_id' : 'c.tenant_id'}=$1 ORDER BY ub.billing_month DESC,ub.id DESC,c.tenant_id`,
          [req.user.sub],
        )
      ).rows,
    );
  } catch {
    res.status(500).json({ message: 'Could not load utility charges.' });
  }
});
router.get('/charges/:id', async (req, res) => {
  if (!positiveId(req.params.id))
    return res.status(400).json({ message: 'Invalid utility charge.' });
  try {
    const charge = (
      await db.query(
        `${chargeSql} WHERE c.id=$1 AND ${req.user.role === 'owner' ? 'bh.owner_id' : 'c.tenant_id'}=$2`,
        [req.params.id, req.user.sub],
      )
    ).rows[0];
    if (!charge) return res.status(404).json({ message: 'Utility charge not found.' });
    res.json(charge);
  } catch {
    res.status(500).json({ message: 'Could not load this utility charge.' });
  }
});
router.get('/bills/:id/photos/:kind', async (req, res) => {
  if (!positiveId(req.params.id) || !['electricity', 'water'].includes(req.params.kind))
    return res.status(400).json({ message: 'Invalid bill photo.' });
  try {
    const photo = (
      await db.query(
        `SELECT photo.image_data FROM room_utility_bill_photos photo
      JOIN room_utility_bills ub ON ub.id=photo.bill_id JOIN rooms r ON r.id=ub.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE photo.bill_id=$1 AND photo.kind=$2 AND ${req.user.role === 'owner' ? 'bh.owner_id=$3' : 'EXISTS(SELECT 1 FROM room_utility_charges c WHERE c.bill_id=ub.id AND c.tenant_id=$3)'}`,
        [req.params.id, req.params.kind, req.user.sub],
      )
    ).rows[0];
    if (!photo) return res.status(404).json({ message: 'Bill photo not found.' });
    res
      .set({
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${req.params.kind}-bill.webp"`,
      })
      .send(photo.image_data);
  } catch {
    res.status(500).json({ message: 'Could not load this bill photo.' });
  }
});
router.post('/', async (req, res) => {
  if (req.user.role !== 'owner')
    return res.status(403).json({ message: 'Only owners can issue room bills.' });
  const { roomId, billingMonth, electricity, water, expectedTenantIds } = req.body;
  if (
    !positiveId(roomId) ||
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(billingMonth || '') ||
    !Array.isArray(expectedTenantIds) ||
    !expectedTenantIds.length ||
    !expectedTenantIds.every(positiveId)
  )
    return res
      .status(400)
      .json({ message: 'Choose a room, billing month and review its current tenants.' });
  let client;
  try {
    const photos = await preparePhotos(req.body.photos);
    client = await db.connect();
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const grant = await require('../property-team/full-management').scope(client, req);
    const room = (
      await client.query(
        `SELECT r.id,r.room_number FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE r.id=$1 AND ${grant ? 'bh.id' : 'bh.owner_id'}=$2 FOR UPDATE OF r,bh`,
        [roomId, grant?.id ?? req.user.sub],
      )
    ).rows[0];
    if (!room) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Room not found or not owned by you.' });
    }
    const tenants = (await client.query(currentTenantsSql, [roomId])).rows;
    const expected = [...new Set(expectedTenantIds.map(String))].sort();
    if (
      !tenants.length ||
      JSON.stringify(tenants.map((t) => String(t.tenant_id)).sort()) !== JSON.stringify(expected)
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message:
          'The current tenants changed or this room is vacant. Reload the room and review the split again.',
      });
    }
    let shares;
    try {
      shares = splitUtilities(electricity, water, tenants.length);
    } catch (error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: error.message });
    }
    const bill = (
      await client.query(
        `INSERT INTO room_utility_bills(room_id,owner_id,billing_month,electricity_cents,water_cents,tenant_count)
      VALUES($1,$2,$3::date,$4,$5,$6) RETURNING id`,
        [
          roomId,
          grant?.owner_id ?? req.user.sub,
          billingMonth + '-01',
          cents(electricity),
          cents(water),
          tenants.length,
        ],
      )
    ).rows[0];
    for (const [kind, bytes] of Object.entries(photos))
      await client.query(
        'INSERT INTO room_utility_bill_photos(bill_id,kind,image_data) VALUES($1,$2,$3)',
        [bill.id, kind, bytes],
      );
    for (let index = 0; index < tenants.length; index++) {
      const tenant = tenants[index],
        share = shares[index];
      await client.query(
        `INSERT INTO room_utility_charges(bill_id,tenant_id,lease_id,booking_id,electricity_cents,water_cents)
        VALUES($1,$2,$3,$4,$5,$6)`,
        [
          bill.id,
          tenant.tenant_id,
          tenant.lease_id,
          tenant.booking_id,
          share.electricity_cents,
          share.water_cents,
        ],
      );
    }
    if (grant) await require('../property-team/access').event(client, grant.id, req.user.sub,
      'utility_bill_created', null, 'Bill ' + bill.id, { recordId: bill.id, roomNumber: room.room_number,
        amount: ((cents(electricity)+cents(water))/100).toFixed(2) });
    await client.query('COMMIT');
    res.status(201).json({ id: bill.id, tenant_count: tenants.length });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    if (error.status === 403 || error.status === 404) return res.status(error.status).json({ message: error.message });
    res
      .status(
        error.status === 400 ? 400 : ['23505', '40001', '40P01'].includes(error.code) ? 409 : 500,
      )
      .json({
        message:
          error.status === 400
            ? error.message
            : error.code === '23505'
              ? 'A utility bill already exists for this room and month. Check the issued bills.'
              : ['40001', '40P01'].includes(error.code)
                ? 'Room assignments changed. Reload and review the split again.'
                : 'Could not issue this utility bill. No charges were created.',
      });
  } finally {
    client?.release();
  }
});
router.post('/charges/:id/receipt', async (req, res) => {
  if (req.user.role !== 'tenant')
    return res.status(403).json({ message: 'Only tenants can submit their utility receipts.' });
  const { paymentMethod, referenceNumber, proofImage } = req.body;
  const reference =
    typeof referenceNumber === 'string' ? referenceNumber.replace(/[\s-]/g, '').toUpperCase() : '';
  if (
    !positiveId(req.params.id) ||
    !['gcash', 'bank_transfer', 'cash'].includes(paymentMethod) ||
    (reference && !/^[A-Z0-9]{6,100}$/.test(reference))
  )
    return res.status(400).json({
      message: 'Choose a valid payment method and optional reference (6–100 letters or digits).',
    });
  if (!validReceipt(proofImage) || !(await validDataImage(proofImage)))
    return res.status(400).json({ message: 'Upload a valid JPG, PNG or WebP receipt up to 5 MB.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const charge = (
      await client.query(`${chargeSql} WHERE c.id=$1 AND c.tenant_id=$2 FOR UPDATE OF c,bh`, [
        req.params.id,
        req.user.sub,
      ])
    ).rows[0];
    if (!charge) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Utility charge not found.' });
    }
    if (['paid', 'pending'].includes(charge.payment_status)) {
      await client.query('ROLLBACK');
      return res
        .status(409)
        .json({ message: 'This utility charge already has a paid or pending receipt.' });
    }
    const payment = (
      await client.query(
        `INSERT INTO payments(booking_id,utility_charge_id,amount,payment_for,payment_method,reference_number,
      payment_status,submitted_by_role,rent_month,proof_image,gcash_account_name,gcash_number)
      VALUES($1,$2,$3,'utility',$4,$5,'pending','tenant',$6::date,$7,$8,$9) RETURNING id`,
        [
          charge.booking_id,
          charge.id,
          charge.amount,
          paymentMethod,
          reference || null,
          charge.billing_month + '-01',
          proofImage,
          paymentMethod === 'gcash' ? charge.gcash_account_name : null,
          paymentMethod === 'gcash' ? charge.gcash_number : null,
        ],
      )
    ).rows[0];
    await receiving.capture(client,payment);
    await client.query('COMMIT');
    res.status(201).json(payment);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || (error.code === '23505' ? 409 : 500)).json({
      message:
        error.status ? error.message : error.code === '23505'
          ? 'A receipt for this charge or reference is already pending or paid.'
          : 'Could not submit your utility receipt.',
    });
  } finally {
    client?.release();
  }
});
module.exports = router;

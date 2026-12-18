const { manager } = require('./full-management');
const { createHash } = require('node:crypto');
const { validatePhotos, syncPhotos } = require('../properties/property-photos');
const { event, fail } = require('./access');
const { positiveId } = require('../payments/payment-fields');
const { creditSelect, creditForMonth } = require('../bookings/reservation-rules');
const { currentTenantsSql } = require('../payments/utility-billing');

const profile = 'name,description,address_line,barangay,contact_number,email,rules';
const photoRevision = photos => createHash('sha256').update(JSON.stringify(photos)).digest('hex');
const receiptFields = `p.id,p.public_reference,p.booking_id,p.amount,p.payment_for,p.payment_method,
  p.reference_number,p.payment_status,p.receipt_group_id,p.payment_provider,p.proof_image,
  b.stay_type,r.room_number,u.full_name AS tenant_name`;
const receiptFrom = `FROM payments p JOIN bookings b ON b.id=p.booking_id
  JOIN rooms r ON r.id=b.room_id JOIN users u ON u.id=b.tenant_id`;

async function receipt(client, propertyId, id, lock) {
  if (!positiveId(id)) throw fail(400, 'Choose a valid payment.');
  const items = (await client.query(`SELECT ${receiptFields} ${receiptFrom}
    WHERE r.boarding_house_id=$1 AND (p.id=$2 OR p.receipt_group_id=(
      SELECT receipt_group_id FROM payments WHERE id=$2))
    ORDER BY p.id ${lock ? 'FOR UPDATE OF p' : ''}`, [propertyId, id])).rows;
  if (!items.some(item => Number(item.id) === Number(id))) throw fail(404, 'Payment not found.');
  const group = items[0].receipt_group_id;
  if (group && (await client.query('SELECT count(*)::int AS n FROM payments WHERE receipt_group_id=$1', [group])).rows[0].n !== items.length)
    throw fail(409, 'This receipt covers more than one property. Contact the owner.');
  return items;
}

module.exports = function managementRoutes(router, db, route, transaction) {
  const get = (path, read) => router.get('/:propertyId/management/' + path, route(async req => {
    const grant = await manager(db, req.params.propertyId, req.user);
    return read(req, grant.id);
  }));
  get('property', async (_, id) => {
    const row = (await db.query(`SELECT ${profile},property_images FROM boarding_houses WHERE id=$1`, [id])).rows[0];
    if (!row) throw fail(404, 'Property not found.');
    return { ...row, photoRevision: photoRevision(row.property_images ?? []) };
  });
  router.patch('/:propertyId/management/property', route(req => transaction(db, async client => {
    const { id, owner_id } = await manager(client, req.params.propertyId, req.user, 'updateProperty');
    const { propertyImages, photoRevision: expectedRevision, ...input } = req.body || {};
    const limits = { name: 120, description: 3000, address_line: 180, barangay: 80, contact_number: 20, email: 150, rules: 3000 };
    const keys = Object.keys(input);
    if (keys.some(k => !Object.hasOwn(limits, k) || typeof input[k] !== 'string' ||
        input[k].length > limits[k] || (['name','address_line','barangay'].includes(k) && !input[k].trim())) ||
        (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)))
      throw fail(400, 'Check the property fields and contact email.');
    const values = [id, ...keys.map(k => input[k].trim())];
    const changes = keys.map((k, i) => k + '=$' + (i + 2));
    const details = { fields: keys };
    let photos;
    if (propertyImages !== undefined) {
      const current = (await client.query('SELECT property_images FROM boarding_houses WHERE id=$1', [id])).rows[0];
      const existing = current.property_images ?? [];
      if (expectedRevision !== photoRevision(existing))
        throw fail(409, 'The property photos have changed. Reopen Edit property to see the latest photos.');
      photos = await validatePhotos(propertyImages, 'Property photos', { existing });
      if (photos.length !== propertyImages.length) throw fail(400, 'Choose each property photo only once.');
      if (photos.length !== existing.length || photos.some((photo, i) => photo !== existing[i])) {
        values.push(JSON.stringify(photos));
        changes.push('property_images=$' + values.length + '::jsonb');
        details.fields.push('property_images');
        details.photos = {
          added: photos.filter(photo => !existing.includes(photo)).length,
          removed: existing.filter(photo => !photos.includes(photo)).length,
          total: photos.length,
          coverChanged: photos[0] !== existing[0],
        };
      }
    }
    if (!changes.length) throw fail(400, 'Make a change before saving the property.');
    await client.query(`UPDATE boarding_houses SET ${changes.join(',')} WHERE id=$1`, values);
    if (details.photos) await syncPhotos(client, owner_id, id, photos, 'property');
    await event(client, id, req.user.sub, 'property_updated', null, 'Property ' + id, details);
    return { message: 'Property information updated.' };
  })));

  get('report', async (req, id) => {
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(req.query.month || '')) throw fail(400, 'Choose a month.');
    const rows = (await db.query(`SELECT p.payment_for,count(*)::int AS receipts,sum(p.amount) AS total
      FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id
      WHERE r.boarding_house_id=$1 AND p.payment_status='paid' AND p.gateway_livemode IS DISTINCT FROM FALSE
      AND to_char(COALESCE(p.paid_at,p.reviewed_at,p.created_at) AT TIME ZONE 'Asia/Manila','YYYY-MM')=$2
      GROUP BY p.payment_for ORDER BY p.payment_for`, [id, req.query.month])).rows;
    return rows;
  });
  get('occupants', async (_, id) => (await db.query(`SELECT r.id,r.room_number,
    jsonb_agg(t ORDER BY t.tenant_id) AS tenants FROM rooms r JOIN LATERAL (
      ${currentTenantsSql.replace('l.room_id=$1','l.room_id=r.id')}
    ) t ON TRUE WHERE r.boarding_house_id=$1 GROUP BY r.id ORDER BY r.room_number`, [id])).rows);
  get('bills', async (req, id) => {
    const month = req.query.month;
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month || '')) throw fail(400, 'Choose a billing month.');
    const rent = (await db.query(`SELECT b.id AS booking_id,r.room_number,u.full_name AS tenant_name,
      ${creditSelect},l.monthly_rate,COALESCE(sum(p.amount) FILTER (WHERE p.payment_status='paid'),0) AS paid,
      bool_or(p.payment_status='pending') AS pending FROM leases l JOIN bookings b ON b.id=l.booking_id
      JOIN rooms r ON r.id=l.room_id JOIN users u ON u.id=l.tenant_id
      LEFT JOIN payments p ON p.booking_id=b.id AND p.payment_for='rent' AND p.rent_month=$2::date
        AND p.gateway_livemode IS DISTINCT FROM false
      WHERE r.boarding_house_id=$1 AND b.status IN ('confirmed','checked_in','completed')
        AND l.status IN ('active','ended','terminated') AND date_trunc('month',l.start_date)<=$2::date
        AND (l.end_date IS NULL OR l.end_date>=$2::date)
      GROUP BY b.id,r.id,u.id,l.id ORDER BY r.room_number,u.full_name`, [id,month+'-01'])).rows;
    const utilities = (await db.query(`SELECT c.id AS utility_charge_id,c.booking_id,r.room_number,u.full_name AS tenant_name,
      (c.electricity_cents+c.water_cents)::numeric/100 AS amount FROM room_utility_charges c
      JOIN room_utility_bills ub ON ub.id=c.bill_id JOIN rooms r ON r.id=ub.room_id JOIN users u ON u.id=c.tenant_id
      WHERE r.boarding_house_id=$1 AND ub.billing_month=$2 AND NOT EXISTS
      (SELECT 1 FROM payments p WHERE p.utility_charge_id=c.id AND p.payment_status IN ('pending','paid'))
      ORDER BY r.room_number,u.full_name`,[id,month+'-01'])).rows;
    return [...rent.map(row => ({ ...row, amount: (Math.round(row.monthly_rate*100) - Math.round(row.paid*100) -
      creditForMonth(row,month))/100 })).filter(row => !row.pending && row.amount > 0), ...utilities];
  });
  get('payments/:id', (req, id) => receipt(db, id, req.params.id, false));
  get('balance/:id', async (req, id) => {
    if (!positiveId(req.params.id)) throw fail(400, 'Choose a booking.');
    const booking = (await db.query(`SELECT b.id,b.stay_total_cents,b.status FROM bookings b
      JOIN rooms r ON r.id=b.room_id WHERE b.id=$1 AND r.boarding_house_id=$2 AND b.stay_type='transient'`,
      [req.params.id,id])).rows[0];
    if (!booking) throw fail(404, 'Stay not found.');
    const summary = await require('../bookings/transient-stays').totals(db,booking);
    return { amount: summary.balance_cents / 100 };
  });
  router.post('/:propertyId/management/payments/:id/review', route(req => transaction(db, async client => {
    const { id } = await manager(client, req.params.propertyId, req.user, true);
    const { decision, confirmed, reason } = req.body || {};
    if (!['paid','failed'].includes(decision) || confirmed !== true || typeof reason !== 'string' ||
        reason.length > 500 || (decision === 'failed' && reason.trim().length < 5))
      throw fail(400, 'Confirm your decision and give a reason when declining.');
    const items = await receipt(client, id, req.params.id, true);
    if (!items.some(p => p.proof_image) || items.some(p => p.payment_status !== 'pending' ||
        p.payment_provider || p.stay_type === 'transient' || p.payment_for === 'reservation'))
      throw fail(409, 'This receipt requires booking review or is no longer pending.');
    await client.query(`UPDATE payments SET payment_status=$1::varchar,review_note=$2,reviewed_by=$3,reviewed_at=NOW(),
      paid_at=CASE WHEN $1::varchar='paid' THEN NOW() ELSE paid_at END WHERE id=ANY($4::bigint[])`,
      [decision,reason.trim() || null,req.user.sub,items.map(p => p.id)]);
    for (const item of items) await event(client, id, req.user.sub,
      decision === 'paid' ? 'payment_verified' : 'payment_declined', null, item.public_reference,
      { recordId: item.id, roomNumber: item.room_number, amount: item.amount });
    return { message: decision === 'paid' ? 'Payment verified.' : 'Payment declined.' };
  })));
};

const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId } = require('../payments/payment-fields');
const { validatePhotos, readPhotos } = require('./maintenance-photos');
const {validDataImage}=require('../images/image-processing');
const router = express.Router();
const categories = new Set([
  'plumbing',
  'electrical',
  'appliance',
  'structural',
  'pest',
  'cleaning',
  'other',
]);
const priorities = new Set(['low', 'normal', 'high']);
const statuses = new Set(['pending', 'in_progress', 'resolved', 'declined', 'cancelled']);
const uuid = (value) =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date";
const currentLease = `l.status='active' AND l.start_date<=${today} AND (l.end_date IS NULL OR l.end_date>=${today})`;
const selectRequest = `SELECT m.*,(SELECT count(*)::integer FROM maintenance_request_photos p WHERE p.request_id=m.id) AS photo_count,r.room_number,bh.name AS property_name,bh.owner_id AS current_owner_id,
  tenant.full_name AS tenant_name,owner.full_name AS owner_name,
  tenant.public_id AS tenant_public_id,owner.public_id AS owner_public_id,
  tenant.profile_image AS tenant_profile_image,owner.profile_image AS owner_profile_image
  FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id
  JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users tenant ON tenant.id=m.tenant_id JOIN users owner ON owner.id=bh.owner_id`;
const scope = (role) => (role === 'tenant' ? 'm.tenant_id' : 'bh.owner_id');
const failure = (message, status = 409) =>
  Object.assign(new Error(message), { status, publicMessage: message });
const errorResponse = (res, error) =>
  res.status(error.status || 500).json({
    message:
      error.publicMessage || 'Could not save maintenance information. Refresh and try again.',
  });
router.use(authenticateToken, async (req, res, next) => {
  if (!['tenant', 'owner'].includes(req.user.role))
    return res
      .status(403)
      .json({ message: 'Maintenance requests are available to tenants and property owners.' });
  try {
    const user = await db.query('SELECT id FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE', [
      req.user.sub,
      req.user.role,
    ]);
    if (!user.rowCount) return res.status(403).json({ message: 'An active account is required.' });
    res.set('Cache-Control', 'no-store');
    next();
  } catch (error) {
    errorResponse(res, error);
  }
});
router.get('/options', async (req, res) => {
  if (req.user.role !== 'tenant')
    return res
      .status(403)
      .json({ message: 'Only tenants can choose a leased room for a request.' });
  try {
    const result = await db.query(
      `SELECT l.id AS lease_id,r.id AS room_id,r.room_number,bh.name AS property_name,owner.full_name AS owner_name
      FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      JOIN users owner ON owner.id=bh.owner_id WHERE l.tenant_id=$1 AND ${currentLease} AND owner.is_active=TRUE
      ORDER BY bh.name,r.room_number,l.id`,
      [req.user.sub],
    );
    res.json(result.rows);
  } catch (error) {
    errorResponse(res, error);
  }
});
router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `${selectRequest} WHERE ${scope(req.user.role)}=$1
      ORDER BY CASE m.status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
      CASE m.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,m.created_at DESC,m.id DESC`,
      [req.user.sub],
    );
    res.json(result.rows);
  } catch (error) {
    errorResponse(res, error);
  }
});
async function detail(connection, id, user) {
  const request = (
    await connection.query(`${selectRequest} WHERE m.id=$1 AND ${scope(user.role)}=$2`, [
      id,
      user.sub,
    ])
  ).rows[0];
  if (!request) throw failure('Maintenance request was not found.', 404);
  const events = (
    await connection.query(
      // Older manager responses used 'owner'. Match the audit entry from the
      // same transaction so an ownership transfer cannot relabel a past owner.
      `SELECT e.id,CASE WHEN e.actor_role='owner' AND EXISTS (
          SELECT 1 FROM property_team_events team JOIN rooms r ON r.boarding_house_id=team.property_id
          WHERE r.id=$3 AND team.action='maintenance_updated' AND team.record_reference=$2
          AND team.actor_id=e.actor_id AND team.created_at=e.created_at AND e.actor_id<>$4
        ) THEN 'manager' ELSE e.actor_role END AS actor_role,
        e.from_status,e.to_status,e.note,e.created_at,e.scheduled_at,u.full_name AS actor_name
    FROM maintenance_request_events e JOIN users u ON u.id=e.actor_id WHERE e.request_id=$1 ORDER BY e.id`,
      [id,request.public_reference,request.room_id,request.owner_id],
    )
  ).rows;
  return { ...request, events, photos: await readPhotos(connection, id) };
}
router.get('/:id', async (req, res) => {
  if (!positiveId(req.params.id))
    return res.status(400).json({ message: 'Choose a valid maintenance request.' });
  try {
    res.json(await detail(db, Number(req.params.id), req.user));
  } catch (error) {
    errorResponse(res, error);
  }
});
function sameSubmission(row, body) {
  return (
    Number(row.lease_id) === Number(body.leaseId) &&
    row.title === body.title.trim() &&
    row.description === body.description.trim() &&
    row.category === body.category &&
    row.priority === body.priority
  );
}
router.post('/', async (req, res) => {
  if (req.user.role !== 'tenant')
    return res.status(403).json({ message: 'Only tenants can send maintenance requests.' });
  const body = { ...req.body, photos: req.body?.photos === undefined ? [] : req.body.photos };
  if (!validatePhotos(body.photos) || !(await Promise.all(body.photos.map(validDataImage))).every(Boolean))
    return res
      .status(400)
      .json({ message: 'Attach up to 3 JPG, PNG or WebP photos, at most 2 MB each.' });
  if (
    !positiveId(body.leaseId) ||
    !uuid(body.clientRequestId) ||
    typeof body.title !== 'string' ||
    body.title.trim().length < 3 ||
    body.title.length > 120 ||
    typeof body.description !== 'string' ||
    body.description.trim().length < 10 ||
    body.description.length > 2000 ||
    !categories.has(body.category) ||
    !priorities.has(body.priority)
  )
    return res.status(400).json({
      message:
        'Choose your leased room, category and priority. Enter a title of 3–120 characters and a description of 10–2,000 characters.',
    });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    let existing = (
      await client.query(
        'SELECT * FROM maintenance_requests WHERE tenant_id=$1 AND client_request_id=$2',
        [req.user.sub, body.clientRequestId],
      )
    ).rows[0];
    let created = false;
    if (!existing) {
      const lease = (
        await client.query(
          `SELECT l.id,l.room_id,bh.owner_id FROM leases l JOIN rooms r ON r.id=l.room_id
        JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN users owner ON owner.id=bh.owner_id
        WHERE l.id=$1 AND l.tenant_id=$2 AND ${currentLease} AND owner.is_active=TRUE FOR SHARE OF l,r,bh`,
          [Number(body.leaseId), req.user.sub],
        )
      ).rows[0];
      if (!lease) throw failure('Choose a room with a current active lease belonging to you.', 400);
      existing = (
        await client.query(
          `INSERT INTO maintenance_requests(lease_id,room_id,tenant_id,owner_id,client_request_id,title,description,category,priority)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(tenant_id,client_request_id) DO NOTHING RETURNING *`,
          [
            lease.id,
            lease.room_id,
            req.user.sub,
            lease.owner_id,
            body.clientRequestId,
            body.title.trim(),
            body.description.trim(),
            body.category,
            body.priority,
          ],
        )
      ).rows[0];
      created = !!existing;
      if (!existing)
        existing = (
          await client.query(
            'SELECT * FROM maintenance_requests WHERE tenant_id=$1 AND client_request_id=$2',
            [req.user.sub, body.clientRequestId],
          )
        ).rows[0];
      if (created) {
        for (const [position, photo] of body.photos.entries())
          await client.query(
            'INSERT INTO maintenance_request_photos(request_id,position,data_url) VALUES($1,$2,$3)',
            [existing.id, position, photo],
          );
        await client.query(
          `INSERT INTO maintenance_request_events(request_id,actor_id,actor_role,from_status,to_status,note)
        VALUES($1,$2,'tenant',NULL,'pending','Request submitted.')`,
          [existing.id, req.user.sub],
        );
      }
    }
    if (
      !existing ||
      !sameSubmission(existing, body) ||
      JSON.stringify(await readPhotos(client, existing.id)) !== JSON.stringify(body.photos)
    )
      throw failure(
        'This submission was already used for another request. Check your requests before submitting again.',
      );
    const result = await detail(client, existing.id, req.user);
    await client.query('COMMIT');
    res.status(created ? 201 : 200).json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    errorResponse(res, error);
  } finally {
    client?.release();
  }
});
router.patch('/:id', async (req, res) => {
  const { status, note = '', expectedVersion } = req.body || {};
  const scheduled=req.body.scheduledAt;
  if(scheduled!==undefined && (req.user.role!=='owner'||scheduled!==null&&(typeof scheduled!=='string'||!Number.isFinite(Date.parse(scheduled)))))return res.status(400).json({message:'Choose a valid repair date and time.'});
  if (
    !positiveId(req.params.id) ||
    !statuses.has(status) ||
    typeof note !== 'string' ||
    note.length > 1000 ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1
  )
    return res.status(400).json({
      message:
        'Choose a valid action and keep your response within 1,000 characters. Refresh the request before updating it.',
    });
  if (req.user.role === 'tenant' && status !== 'cancelled')
    return res.status(403).json({ message: 'Tenants can only cancel their own pending requests.' });
  if (req.user.role === 'owner' && status === 'cancelled')
    return res.status(403).json({ message: 'Only the requesting tenant can cancel a request.' });
  if (req.user.role === 'owner' && status === 'declined' && note.trim().length < 5)
    return res
      .status(400)
      .json({ message: 'Explain why this request is declined (at least 5 characters).' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const request = (
      await client.query(
        `${selectRequest} WHERE m.id=$1 AND ${scope(req.user.role)}=$2 FOR UPDATE OF m,bh`,
        [Number(req.params.id), req.user.sub],
      )
    ).rows[0];
    if (!request) throw failure('Maintenance request was not found.', 404);
    if (request.version !== expectedVersion)
      throw failure('This request changed. Refresh its details before updating it.');
    const allowed =
      req.user.role === 'tenant'
        ? request.status === 'pending'
        : request.status === 'pending'
          ? ['pending', 'in_progress', 'resolved', 'declined'].includes(status)
          : request.status === 'in_progress' && ['in_progress', 'resolved'].includes(status);
    if (!allowed)
      throw failure('This action is no longer available for the current request status.');
    const scheduleChanged=scheduled!==undefined && (scheduled?new Date(scheduled).toISOString():null)!==(request.scheduled_at?new Date(request.scheduled_at).toISOString():null);
    if (status === request.status && (!note.trim() || note.trim() === request.owner_response) && !scheduleChanged)
      throw failure('Change the status or enter a new response before saving.');
    const updated = await client.query(
      `UPDATE maintenance_requests SET status=$2::text,owner_response=CASE WHEN $3='owner' AND $4<>'' THEN $4 ELSE owner_response END,
      scheduled_at=CASE WHEN $6 THEN $7::timestamptz ELSE scheduled_at END,
      version=version+1,updated_at=CURRENT_TIMESTAMP,closed_at=CASE WHEN $2 IN ('resolved','declined','cancelled') THEN CURRENT_TIMESTAMP ELSE NULL END
      WHERE id=$1 AND version=$5 RETURNING id`,
      [request.id, status, req.user.role, note.trim(), expectedVersion,scheduled!==undefined,scheduled||null],
    );
    if (updated.rowCount !== 1) throw failure('The request changed. Refresh and try again.');
    await client.query(
      `INSERT INTO maintenance_request_events(request_id,actor_id,actor_role,from_status,to_status,note,scheduled_at)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [request.id, req.user.sub, req.user.role, request.status, status, note.trim(),scheduled===undefined?request.scheduled_at||null:scheduled],
    );
    const result = await detail(client, request.id, req.user);
    await client.query('COMMIT');
    res.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    errorResponse(res, error);
  } finally {
    client?.release();
  }
});
router.delete('/bulk', require('./maintenance-bulk-deletion')(db));
router.delete('/:id', require('./maintenance-deletion')(db));
module.exports = router;

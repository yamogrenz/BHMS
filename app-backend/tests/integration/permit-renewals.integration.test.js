process.env.KALIRENT_DATABASE_ADMIN = '1';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const express = require('express'),
  jwt = require('jsonwebtoken'),
  { randomUUID } = require('node:crypto');
const pool = require('../../src/config/database'),
  schema = 'kalirent_permit_test_' + randomUUID().replaceAll('-', '');
const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
const { manilaToday } = require('../../src/features/payments/rent-reminders');
const year = Number(manilaToday().slice(0, 4)),
  oldSecret = process.env.JWT_SECRET;
let server, origin;
async function connect() {
  const c = await pool.connect();
  await c.query(`SET search_path=${schema}`);
  return c;
}
async function query(sql, args) {
  const c = await connect();
  try {
    return await c.query(sql, args);
  } finally {
    c.release();
  }
}
before(async () => {
  assert(/^kalirent_permit_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8'));
  const dir = path.join(__dirname, '../../database/migrations');
  for (const name of [
    'messaging.sql',
    'tenant-gcash-payments.sql',
    'owner-gcash-gateway.sql',
    'owner-payment-accounts.sql',
    'platform-linked-payments.sql',
    'monthly-rent-approval.sql',
    'tenant-lease-invitations.sql',
    'room-availability-waitlist.sql',
    'maintenance-requests.sql',
    'maintenance-request-photos.sql',
    ...fs
      .readdirSync(dir)
      .filter((n) => /^\d{8}-.+\.sql$/.test(n))
      .sort(),
  ])
    await query(fs.readFileSync(path.join(dir, name), 'utf8').replace(/^BEGIN;|^COMMIT;/gm, ''));
  require.cache[require.resolve('../../src/config/database')].exports = { query, connect };
  process.env.JWT_SECRET = 'isolated-permit-tests';
  const app = express();
  app.use(express.json({ limit: '40mb' }));
  app.use('/properties', require('../../src/features/properties/boarding-houses.routes'));
  app.use('/rooms', require('../../src/features/rooms/rooms.routes'));
  app.use('/bookings', require('../../src/features/bookings/bookings.routes'));
  app.use('/visits', require('../../src/features/visits/visits.routes'));
  app.use('/leases', require('../../src/features/leases/leases.routes'));
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  app.use('/notifications', require('../../src/features/system/notifications.routes').router);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
function details(y = year) {
  return {
    issuedDate: `${Math.min(y, year)}-01-01`,
    expiryDate: `${y}-01-31`,
    permitYear: y,
    permitNumber: 'PERMIT-' + y,
    plateNumber: 'PLATE-1',
    classification: 'RENEWAL',
  };
}
beforeEach(async () => {
  await query('TRUNCATE users RESTART IDENTITY CASCADE');
  await query(
    "INSERT INTO users(id,full_name,email,password_hash,role) VALUES(1,'Tenant','tenant@example.test','test-only','tenant'),(7,'Owner','owner@example.test','test-only','owner'),(8,'Other owner','other@example.test','test-only','owner'),(9,'Admin','admin@example.test','test-only','admin')",
  );
  await query(
    "INSERT INTO boarding_houses(id,owner_id,name,address_line,barangay,status,permit_details,permit_images,permit_verified_year) VALUES(1,7,'Test property','Test street','Estancia','approved',$1::jsonb,$2::jsonb,$3)",
    [
      JSON.stringify({ ...details(year - 1), expiryDate: `${year - 1}-12-31` }),
      JSON.stringify([photo]),
      year - 1,
    ],
  );
  await query(
    "INSERT INTO rooms(id,boarding_house_id,room_number,room_type,capacity,monthly_rate,status) VALUES(1,1,'101','bedspace',3,1500,'available')",
  );
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  assert(/^kalirent_permit_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await pool.end();
  if (oldSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = oldSecret;
});
async function request(method, url, body, sub = 7, role = 'owner', authenticated = true) {
  const r = await fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(authenticated
        ? { Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET) }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
}
const submit = (extra = {}, sub = 7) =>
  request(
    'POST',
    '/properties/1/permit/submissions',
    { permitDetails: details(), permitImages: [photo], clientRequestId: randomUUID(), ...extra },
    sub,
    'owner',
  );
async function pending(extra = {}) {
  const r = await submit(extra);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const review = (s, decision = 'approve', extra = {}) =>
  request(
    'POST',
    `/properties/1/permit/submissions/${s.id}/review`,
    {
      decision,
      expectedRevision: 0,
      confirmReview: true,
      documentsChecked: true,
      note: decision === 'decline' ? 'Please provide a clear current document.' : '',
      ...extra,
    },
    9,
    'admin',
  );
const compliance = () => require('../../src/features/properties/permit-compliance');
const house = async () => (await query('SELECT * FROM boarding_houses WHERE id=1')).rows[0];
const addRoomPhoto = (roomId) => query(
  "INSERT INTO images(owner_id,room_id,image_type,file_url) VALUES(7,$1,'room',$2)",
  [roomId, `/uploads/room/${roomId}.webp`],
);
test('owner room visibility hides discovery and new requests while preserving booking history',async()=>{
  assert.equal((await request('GET','/rooms',undefined,1,'tenant')).body.length,1);
  const booking=await application();assert.equal(booking.status,201,JSON.stringify(booking.body));
  const hide=await request('PUT','/rooms/1',{isPublic:false});
  assert.equal(hide.status,200,JSON.stringify(hide.body));assert.equal(hide.body.is_public,false);
  for(const url of ['/rooms','/rooms?boardingHouseId=1'])assert.deepEqual((await request('GET',url)).body,[]);
  assert.equal((await request('GET','/rooms/1')).status,404);
  const inventory=await request('GET','/rooms/mine');assert.equal(inventory.body[0].is_public,false);
  assert.equal((await application()).status,409);
  assert.equal((await request('POST','/visits',{roomId:1,preferredVisitDate:`${year+1}-02-01`,preferredVisitTime:'12:00'},1,'tenant')).status,400);
  assert.equal((await request('PUT','/rooms/1/saved',{},1,'tenant')).status,404);
  const history=await request('GET','/bookings',undefined,1,'tenant');assert.equal(history.status,200);assert.equal(history.body.length,1);
  assert.equal((await request('GET',`/bookings/${booking.body.id}`,undefined,1,'tenant')).status,200);
  assert.equal((await query('SELECT status FROM bookings WHERE id=$1',[booking.body.id])).rows[0].status,'pending');
  await addRoomPhoto(1);
  assert.equal((await request('PUT','/rooms/1',{isPublic:true})).status,200);
  assert.equal((await request('GET','/rooms')).body.length,1);
  await query("UPDATE boarding_houses SET status='pending' WHERE id=1");
  assert.deepEqual((await request('GET','/rooms')).body,[],'Public cannot bypass property approval');
});
test('only the owning account can change visibility and visibility must be a boolean',async()=>{
  assert.equal((await request('PUT','/rooms/1',{isPublic:false},8,'owner')).status,403);
  assert.equal((await request('PUT','/rooms/1',{isPublic:false},1,'tenant')).status,403);
  for(const isPublic of ['false',0,null,{},[]])assert.equal((await request('PUT','/rooms/1',{isPublic})).status,400);
  assert.equal((await query('SELECT is_public FROM rooms WHERE id=1')).rows[0].is_public,true);
});
test('hidden rooms do not accept waitlists or send availability alerts until republished',async()=>{
  const keys=['RESEND_API_KEY','INVITATION_EMAIL_FROM','APP_PUBLIC_URL'],old=keys.map(key=>process.env[key]);
  Object.assign(process.env,{RESEND_API_KEY:'test-only',INVITATION_EMAIL_FROM:'Test <test@example.test>',APP_PUBLIC_URL:'https://example.test'});
  try{
    await request('PUT','/rooms/1',{isPublic:false});
    assert.equal((await request('POST','/rooms/1/waitlist',{consent:true},1,'tenant')).status,404);
    await query('INSERT INTO room_availability_waitlist(tenant_id,room_id,notification_key) VALUES(1,1,$1)',[randomUUID()]);
    let sent=0;const {processWaitlist}=require('../../src/features/rooms/room-waitlist');
    await processWaitlist({query,connect},{send:async()=>{sent++;return true;}});assert.equal(sent,0);
    await addRoomPhoto(1);
    await request('PUT','/rooms/1',{isPublic:true});
    await processWaitlist({query,connect},{send:async()=>{sent++;return true;}});assert.equal(sent,1);
  }finally{keys.forEach((key,index)=>{if(old[index]===undefined)delete process.env[key];else process.env[key]=old[index];});}
});
test('new monthly listings persist explicit visibility and legacy updates preserve it',async()=>{
  await query("SELECT setval(pg_get_serial_sequence('rooms','id'),100)");
  for(const withReservation of [false,true]){
    const created=await request('POST','/rooms',{boardingHouseId:1,roomNumber:'Hidden'+withReservation,roomType:'bedspace',monthlyRate:1500,capacity:3,isPublic:false,...(withReservation?{reservationFee:500}: {})});
    assert.equal(created.status,201,JSON.stringify(created.body));assert.equal(created.body.is_public,false);
    const id=created.body.id;
    const update=await request('PUT',`/rooms/${id}`,{description:'Kept hidden'});assert.equal(update.status,200,JSON.stringify(update.body));assert.equal(update.body.is_public,false);
    const blocked = await request('PUT', `/rooms/${id}`, { isPublic: true, description: 'Publish' });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.code, 'ROOM_PHOTO_REQUIRED');
    const saved = (await query('SELECT is_public,description FROM rooms WHERE id=$1', [id])).rows[0];
    assert.deepEqual(saved, { is_public: false, description: 'Kept hidden' });
    await addRoomPhoto(id);
    const publish=await request('PUT',`/rooms/${id}`,{isPublic:true,...(withReservation?{reservationFee:600}: {})});assert.equal(publish.status,200,JSON.stringify(publish.body));assert.equal(publish.body.is_public,true);
    if(withReservation)assert.equal(Number(publish.body.reservation_fee_cents),60000);
  }
});
test('transient visibility is persisted and hidden stays cannot be quoted or requested',async()=>{
  await query("SELECT setval(pg_get_serial_sequence('rooms','id'),100)");
  const created=await request('POST','/rooms',{boardingHouseId:1,roomNumber:'T1',roomType:'transient',nightlyRate:500,capacity:2,isPublic:false});
  assert.equal(created.status,201,JSON.stringify(created.body));assert.equal(created.body.is_public,false);
  const id=created.body.id,url=`/rooms/${id}/availability?checkIn=${year+1}-02-01&arrivalTime=12%3A00&stayDays=1`;
  assert.equal((await request('GET',url)).status,404);
  assert.equal((await request('POST','/bookings',{roomId:id,moveInDate:`${year+1}-02-01`,arrivalTime:'12:00',stayDays:1,numberOfOccupants:1,houseRulesAccepted:true,reservationAccepted:true},1,'tenant')).status,409);
  const blocked = await request('PUT', `/rooms/${id}`, { isPublic: true });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.body.code, 'ROOM_PHOTO_REQUIRED');
  assert.equal((await request('GET', url)).status, 404);
  await addRoomPhoto(id);
  const publish=await request('PUT',`/rooms/${id}`,{isPublic:true});assert.equal(publish.status,200,JSON.stringify(publish.body));assert.equal(publish.body.is_public,true);
  assert.equal((await request('GET',url)).status,200);
  assert.equal((await request('PUT',`/rooms/${id}`,{description:'Still visible'})).body.is_public,true);
  assert.equal((await request('PUT',`/rooms/${id}`,{isPublic:false})).body.is_public,false);
});
async function application() {
  return request(
    'POST',
    '/bookings',
    {
      roomId: 1,
      moveInDate: `${year + 1}-02-01`,
      isOpenEnded: true,
      primaryPurpose: 'student',
      houseRulesAccepted: true,
    },
    1,
    'tenant',
  );
}
test('annual expiry uses December 31 and changes validity at the Manila year boundary', () => {
  const rules = require('../../src/features/properties/mayors-permit');
  assert.equal(rules.permitDetails(details()).expiryDate, `${year}-12-31`);
  const p = { permit_workflow_enabled: true, permit_verified_year: year, status: 'approved' };
  assert.equal(compliance().state(p, false, `${year}-12-31`).status, 'expiring');
  assert.equal(compliance().state(p, false, `${year + 1}-01-01`).status, 'expired');
});
test('admins can approve a permit-free property before owners add and publish rooms', async () => {
  await query("SELECT setval(pg_get_serial_sequence('boarding_houses','id'),100), setval(pg_get_serial_sequence('rooms','id'),100)");
  const created = await request('POST', '/properties', {
    name: 'New property without permit', addressLine: 'Test street',
    barangay: 'Estancia', propertyImages: [photo],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const propertyId = Number(created.body.id);
  assert.equal(created.body.status, 'pending');
  assert.equal(created.body.permit_verified_year, null);
  const room = { boardingHouseId: propertyId, roomNumber: '201', roomType: 'single', monthlyRate: 1500, isPublic: false };
  const statusRoute = '/properties/manage/' + propertyId + '/status';
  const approval = { status: 'approved', expectedStatus: 'pending', confirmChange: true };
  assert.equal((await request('POST', '/rooms', room)).status, 403);
  assert.equal((await request('POST', statusRoute, approval)).status, 403);
  assert.equal((await request('GET', '/properties/' + propertyId)).status, 404);
  const reason = 'Use a clear photo of the main entrance.';
  const rejection = await request('POST', statusRoute, { ...approval, status: 'rejected', rejectionReason: reason }, 9, 'admin');
  assert.equal(rejection.status, 200, JSON.stringify(rejection.body));
  assert.equal(rejection.body.status, 'rejected');
  assert.equal(rejection.body.rejection_reason, reason);
  assert.equal(rejection.body.review_revision, 1);
  assert.equal((await request('GET', '/properties/mine')).body.find(item => Number(item.id) === propertyId).rejection_reason, reason);
  assert.equal((await request('GET', '/properties/mine', null, 8)).body.length, 0);
  assert.equal((await request('GET', '/properties/' + propertyId)).status, 404);
  assert.equal((await request('POST', '/rooms', room)).status, 403);
  const correction = { name: 'Updated property', resubmitForReview: true, expectedReviewRevision: 1 };
  assert.equal((await request('PUT', '/properties/' + propertyId, correction, 8)).status, 403);
  const resubmitted = await request('PUT', '/properties/' + propertyId, correction);
  assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.body));
  assert.equal(resubmitted.body.status, 'pending');
  assert.equal(resubmitted.body.rejection_reason, null);
  assert.equal(resubmitted.body.review_revision, 2);
  assert.equal(resubmitted.body.name, 'Updated property');
  assert.equal((await request('PUT', '/properties/' + propertyId, correction)).status, 409);
  assert.equal((await request('POST', statusRoute, approval, 9, 'admin')).status, 409);
  const approved = await request('POST', statusRoute, { ...approval, expectedReviewRevision: 2 }, 9, 'admin');
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'approved');
  assert.equal(approved.body.permit_verified_year, null);
  assert.equal((await request('POST', '/rooms', room, 8)).status, 403);
  const added = await request('POST', '/rooms', room);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const roomRoute = '/rooms/' + added.body.id;
  assert.equal((await request('PUT', roomRoute, { isPublic: true })).status, 400);
  await addRoomPhoto(added.body.id);
  assert.equal((await request('PUT', roomRoute, { isPublic: true })).status, 200);
  assert.equal((await request('GET', roomRoute)).status, 200);
});
test('approved properties and rooms stay visible with an expired permit', async () => {
  for (const url of ['/rooms', '/properties', '/properties/discover']) {
    const r = await request('GET', url);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.length, 1);
  }
  assert.equal((await request('GET', '/rooms/1')).status, 200);
  assert.equal((await request('GET', '/properties/1')).status, 200);
  assert.equal((await request('GET', '/properties/mine')).body[0].status, 'approved');
  const detail = await request('GET', '/properties/1/permit');
  assert.equal(detail.body.can_accept_new_requests, true);
  assert.equal(detail.body.status, 'expired');
});
test('public prices and paginated searches use only eligible rooms', async () => {
  await query(`INSERT INTO rooms(id,boarding_house_id,room_number,room_type,capacity,monthly_rate,status,is_public,nightly_rate_cents,description)
    VALUES (2,1,'102','bedspace',3,100,'available',false,NULL,'Garden view'),
           (3,1,'103','bedspace',3,1500,'available',true,NULL,'Garden view'),
           (4,1,'104','transient',3,0,'available',true,75000,'Garden view')`);
  await addRoomPhoto(3);
  assert.deepEqual((await request('GET', '/properties?maxRate=500')).body, []);
  const properties = await request('GET', '/properties');
  assert.equal(properties.status, 200, JSON.stringify(properties.body));
  assert.equal(Number(properties.body[0].lowest_monthly_rate), 1500);

  const search = '/rooms?roomType=bedspace&barangay=ESTANCIA&availability=browsable&limit=1';
  for (const [offset, roomId] of [[0, 1], [1, 3]]) {
    const { status, body } = await request('GET', `${search}&offset=${offset}`);
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(body.map(room => Number(room.id)), [roomId]);
  }
  const { status, body } = await request('GET', '/rooms?q=garden&pricePeriod=day&maxPrice=750&availability=open&limit=8');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.map(room => Number(room.id)), [4]);
  assert.equal((await request('GET', '/rooms?limit=101')).status, 400);
});

test('notifications reuse the snapshot until a relevant dashboard topic changes', async () => {
  const notifications = () => request('GET', '/notifications');
  const snapshot = async () => (await query('SELECT known FROM notification_snapshots WHERE recipient_id=7')).rows[0].known;
  const first = await notifications();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const initial = await snapshot();
  assert.equal(initial.__poll.role, 'owner');
  assert.deepEqual(await notifications(), first);
  assert.deepEqual(await snapshot(), initial);
  const booking = await application();
  assert.equal(booking.status, 201, JSON.stringify(booking.body));
  const updated = await notifications();
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert(updated.body.some(alert => alert.target.type === 'booking' && alert.target.recordId === Number(booking.body.id)));
  assert((await snapshot()).__revision > initial.__revision);
});
test('an expired permit does not block visits, bookings or existing-tenant lease setup', async () => {
  const date = (year + 1) + '-02-01';
  const visit = await request('POST', '/visits', { roomId: 1, preferredVisitDate: date, preferredVisitTime: '14:00' }, 1, 'tenant');
  assert.equal(visit.status, 201, JSON.stringify(visit.body));
  assert.equal((await request('PATCH', '/visits/status', { ids: [Number(visit.body.id)], status: 'approved' })).status, 200);
  const booking = await application();
  assert.equal(booking.status, 201, JSON.stringify(booking.body));
  assert.equal((await request('PUT', '/bookings/' + booking.body.id, { status: 'confirmed' })).status, 200);
  await query("INSERT INTO users(id,full_name,email,password_hash,role) VALUES(2,'Other tenant','other-tenant@example.test','test-only','tenant')");
  const lease = await request('POST', '/leases', {
    roomId: 1, tenantEmail: 'other-tenant@example.test', startDate: date,
    monthlyRate: 1500, depositMonths: 0, termsConfirmed: true,
  });
  assert.equal(lease.status, 201, JSON.stringify(lease.body));
});
test('monthly booking confirmation respects admin suspension for single and bulk review', async () => {
  const submitted = await application();
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const id = Number(submitted.body.id);
  await query("UPDATE boarding_houses SET status='suspended' WHERE id=1");
  assert.equal((await request('PUT', '/bookings/' + id, { status: 'confirmed' })).status, 409);
  const selection = { confirmAction: true, bookings: [{ id, expectedStatus: 'pending' }] };
  assert.equal((await request('POST', '/bookings/owner-reviews', { ...selection, status: 'confirmed' })).status, 409);
  assert.equal((await query('SELECT status FROM bookings WHERE id=$1', [id])).rows[0].status, 'pending');
  assert.equal((await query('SELECT 1 FROM leases WHERE booking_id=$1', [id])).rowCount, 0);
  const declined = await request('POST', '/bookings/owner-reviews', {
    ...selection, status: 'rejected', declineReason: 'The property is temporarily suspended.',
  });
  assert.equal(declined.status, 200, JSON.stringify(declined.body));
  assert.equal((await query('SELECT status FROM bookings WHERE id=$1', [id])).rows[0].status, 'rejected');
});
test('only the owner can submit, documents remain private, and incomplete or oversized photos are rejected', async () => {
  assert.equal((await submit({}, 8)).status, 404);
  assert.equal((await request('GET', '/properties/1/permit', null, 1, 'tenant')).status, 403);
  assert.equal((await request('GET', '/properties/1/permit', null, 7, 'owner', false)).status, 401);
  assert.equal((await submit({ permitImages: [] })).status, 400);
  assert.equal(
    (await submit({ permitImages: ['data:image/png;base64,' + 'A'.repeat(8 * 1024 * 1024)] }))
      .status,
    400,
  );
  assert.equal((await submit({ permitDetails: details(year - 1) })).status, 400);
});
test('an optional permit submission waits for admin review and supports safe retries', async () => {
  const key = randomUUID(),
    r = await submit({ clientRequestId: key });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.permit_details.expiryDate, `${year}-12-31`);
  const retry = await submit({ clientRequestId: key });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, r.body.id);
  assert.equal((await submit()).status, 409);
  assert.equal((await query('SELECT * FROM property_permit_submissions')).rowCount, 1);
  assert.equal((await application()).status, 201);
  const detail = await request('GET', '/properties/1/permit');
  assert.equal(detail.body.renewal_status, 'under_review');
});
test('owner self-approval and unchecked or stale admin decisions cannot activate a permit', async () => {
  const s = await pending();
  const body = {
    decision: 'approve',
    expectedRevision: 0,
    confirmReview: true,
    documentsChecked: true,
  };
  assert.equal(
    (await request('POST', `/properties/1/permit/submissions/${s.id}/review`, body)).status,
    403,
  );
  assert.equal((await review(s, 'approve', { documentsChecked: false })).status, 400);
  assert.equal((await review(s, 'approve', { expectedRevision: 3 })).status, 409);
  assert.equal((await house()).permit_verified_year, year - 1);
});
test('verified optional renewal preserves prior documents and keeps listings available', async () => {
  const s = await pending();
  const r = await review(s);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = await house();
  assert.equal(p.permit_verified_year, year);
  assert.equal(p.permit_details.expiryDate, `${year}-12-31`);
  assert.equal((await request('GET', '/rooms')).body.length, 1);
  assert.equal((await application()).status, 201);
  assert.equal((await review(s)).status, 409);
  const history = (await request('GET', '/properties/1/permit')).body.history;
  const retained = history.find((h) => h.has_documents);
  assert(retained);
  const old = (await request('GET', '/properties/1/permit/history/' + retained.id)).body;
  assert.equal(old.permit_details.permitYear, year - 1);
  assert.deepEqual(old.permit_images, [photo]);
});
test('renewal approval never reactivates a manually suspended property', async () => {
  await query("UPDATE boarding_houses SET status='suspended' WHERE id=1");
  const s = await pending();
  assert.equal((await review(s)).status, 200);
  assert.equal((await house()).status, 'suspended');
  assert.equal((await request('GET', '/rooms')).body.length, 0);
});
test('a correction request retains the previous accepted permit and lets the owner resubmit', async () => {
  const s = await pending();
  assert.equal((await review(s, 'decline', { note: '' })).status, 400);
  assert.equal((await review(s, 'decline')).status, 200);
  assert.equal((await house()).permit_verified_year, year - 1);
  assert.equal((await submit()).status, 200);
  assert.equal((await query('SELECT * FROM property_permit_submissions')).rowCount, 2);
});
test('the dedicated admin approval action is independent of private permit documents', async () => {
  assert.equal((await request('PUT', '/properties/1', { permitImages: [photo] })).status, 409);
  assert.equal(
    (await request('PUT', '/properties/1', { status: 'approved' }, 9, 'admin')).status,
    409,
  );
  await query("UPDATE boarding_houses SET status='suspended' WHERE id=1");
  const r = await request(
    'POST',
    '/properties/manage/1/status',
    { status: 'approved', expectedStatus: 'suspended', confirmChange: true },
    9,
    'admin',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await house()).permit_verified_year, year - 1);
});
test('old permit notices stay archived and are hidden from property notifications', async () => {
  await query(
    "INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target) VALUES (9,'permit:1:2026:30','property',1,'Old reminder',$1), (7,'permit:1:missing:missing','property',1,'Old reminder',$1), (9,'permit-submission:99','property',1,'Old renewal review',$1), (7,'property-team:retained','property',1,'Other property notice',$1)",
    [JSON.stringify({ type: 'property', recordId: 1 })],
  );
  const adminResponse = await request('GET', '/notifications', null, 9, 'admin');
  assert.equal(adminResponse.status, 200);
  assert.deepEqual(adminResponse.body, []);
  const ownerResponse = await request('GET', '/notifications');
  assert.equal(ownerResponse.status, 200);
  assert.deepEqual(ownerResponse.body.map(row => row.message), ['Other property notice']);
  assert.equal((await query('SELECT count(*)::int AS count FROM account_notifications')).rows[0].count, 4);
});
test('advance renewal preserves the current-year permit across the year boundary', async () => {
  await query('UPDATE boarding_houses SET permit_verified_year=$1 WHERE id=1', [year]);
  const s = await pending({ permitDetails: details(year + 1) });
  assert.equal((await review(s)).status, 200);
  const p = await house();
  assert.equal(p.permit_verified_year, year + 1);
  assert.equal(p.permit_previous_verified_year, year);
  assert(compliance().current(p, `${year}-12-31`));
  assert(compliance().current(p, `${year + 1}-01-01`));
  assert(!compliance().current(p, `${year + 2}-01-01`));
});
test('expired historic permits leave accepted bookings, active leases and payments accessible', async () => {
  const b = (
    await query(
      "INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,monthly_rate,status) VALUES('BK-EXISTING',1,1,$1,1500,'confirmed') RETURNING id",
      [`${year}-01-01`],
    )
  ).rows[0];
  await query(
    'INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,monthly_rate) VALUES($1,1,7,1,$2,1500)',
    [b.id, `${year}-01-01`],
  );
  await query(
    "INSERT INTO payments(booking_id,amount,payment_for,payment_method,payment_status,submitted_by_role) VALUES($1,1500,'rent','cash','paid','owner')",
    [b.id],
  );
  assert.equal((await query('SELECT status FROM bookings')).rows[0].status, 'confirmed');
  assert.equal((await query('SELECT status FROM leases')).rows[0].status, 'active');
  assert.equal((await query('SELECT payment_status FROM payments')).rows[0].payment_status, 'paid');
  assert.equal((await request('GET', '/bookings', null, 1, 'tenant')).body.length, 1);
  assert.equal((await request('GET', '/leases', null, 1, 'tenant')).status, 200);
  assert.equal((await request('GET', '/payments', null, 1, 'tenant')).status, 200);
});

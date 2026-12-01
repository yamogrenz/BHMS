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
const makeRoomsPubliclyEligible = () => query('UPDATE boarding_houses SET permit_verified_year=$1 WHERE id=1',[year]);
const addRoomPhoto = (roomId) => query(
  "INSERT INTO images(owner_id,room_id,image_type,file_url) VALUES(7,$1,'room',$2)",
  [roomId, `/uploads/room/${roomId}.webp`],
);
test('owner room visibility hides discovery and new requests while preserving booking history',async()=>{
  await makeRoomsPubliclyEligible();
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
  await makeRoomsPubliclyEligible();
  assert.equal((await request('PUT','/rooms/1',{isPublic:false},8,'owner')).status,403);
  assert.equal((await request('PUT','/rooms/1',{isPublic:false},1,'tenant')).status,403);
  for(const isPublic of ['false',0,null,{},[]])assert.equal((await request('PUT','/rooms/1',{isPublic})).status,400);
  assert.equal((await query('SELECT is_public FROM rooms WHERE id=1')).rows[0].is_public,true);
});
test('hidden rooms do not accept waitlists or send availability alerts until republished',async()=>{
  await makeRoomsPubliclyEligible();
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
  await makeRoomsPubliclyEligible();await query("SELECT setval(pg_get_serial_sequence('rooms','id'),100)");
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
  await makeRoomsPubliclyEligible();await query("SELECT setval(pg_get_serial_sequence('rooms','id'),100)");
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
test('expired properties are hidden from all public room and property discovery endpoints', async () => {
  for (const url of ['/rooms', '/properties', '/properties/discover']) {
    const r = await request('GET', url);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, []);
  }
  assert.equal((await request('GET', '/rooms/1')).status, 404);
  assert.equal((await request('GET', '/properties/1')).status, 404);
});
test('owners retain their property inventory and can see an expired status', async () => {
  const r = await request('GET', '/properties/mine');
  assert.equal(r.status, 200);
  assert.equal(r.body[0].permit_status, 'expired');
  assert.equal(r.body[0].status, 'approved');
  const detail = await request('GET', '/properties/1/permit');
  assert.equal(detail.body.can_accept_new_requests, false);
  assert.equal(detail.body.status, 'expired');
});
test('expired permits block new bookings, visit requests and manual tenancies', async () => {
  assert.equal((await application()).status, 409);
  assert.equal(
    (
      await request(
        'POST',
        '/visits',
        { roomId: 1, preferredVisitDate: `${year + 1}-02-01`, preferredVisitTime: '14:00' },
        1,
        'tenant',
      )
    ).status,
    409,
  );
  const lease = await request('POST', '/leases', {
    roomId: 1,
    tenantEmail: 'tenant@example.test',
    startDate: `${year + 1}-02-01`,
    monthlyRate: 1500,
    depositMonths: 0,
    termsConfirmed: true,
  });
  assert.equal(lease.status, 409, JSON.stringify(lease.body));
  assert.equal((await query('SELECT * FROM bookings')).rowCount, 0);
});
test('old pending booking and visit approvals cannot bypass an expired permit', async () => {
  const b = (
    await query(
      "INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,monthly_rate,status) VALUES('BK-PERMIT',1,1,$1,1500,'pending') RETURNING id",
      [`${year + 1}-02-01`],
    )
  ).rows[0];
  assert.equal((await request('PUT', '/bookings/' + b.id, { status: 'confirmed' })).status, 409);
  const v = (
    await query(
      "INSERT INTO visit_requests(room_id,tenant_id,preferred_visit_date,preferred_visit_time) VALUES(1,1,$1,'14:00') RETURNING id",
      [`${year + 1}-02-01`],
    )
  ).rows[0];
  assert.equal(
    (await request('PATCH', '/visits/status', { ids: [Number(v.id)], status: 'approved' })).status,
    409,
  );
  assert.equal(
    (await request('PATCH', '/visits/status', { ids: [Number(v.id)], status: 'declined' })).status,
    200,
    'Owners must still resolve old pending requests.',
  );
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
test('a submission waits for admin review, preserves the expired listing restriction, and supports safe retries', async () => {
  const key = randomUUID(),
    r = await submit({ clientRequestId: key });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.permit_details.expiryDate, `${year}-12-31`);
  const retry = await submit({ clientRequestId: key });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, r.body.id);
  assert.equal((await submit()).status, 409);
  assert.equal((await query('SELECT * FROM property_permit_submissions')).rowCount, 1);
  assert.equal((await application()).status, 409);
  const list = await request('GET', '/properties/mine');
  assert.equal(list.body[0].permit_renewal_pending, true);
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
test('verified current renewal restores listing eligibility and preserves prior documents and leases', async () => {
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
test('generic photo edits and admin activation cannot bypass permit review', async () => {
  assert.equal((await request('PUT', '/properties/1', { permitImages: [photo] })).status, 409);
  assert.equal(
    (await request('PUT', '/properties/1', { status: 'approved' }, 9, 'admin')).status,
    409,
  );
  const r = await request(
    'POST',
    '/properties/manage/1/status',
    { status: 'approved', expectedStatus: 'approved', confirmChange: true },
    9,
    'admin',
  );
  assert.equal(r.status, 409, JSON.stringify(r.body));
});
test('permit reminders use role-specific instructions and stay deduplicated', async () => {
  await query('UPDATE boarding_houses SET permit_verified_year=$1 WHERE id=1', [year]);
  for (const day of [`${year}-12-01`, `${year}-12-17`, `${year}-12-24`, `${year + 1}-01-01`]) {
    await compliance().tick({ query, connect }, day);
    await compliance().tick({ query, connect }, day);
  }
  const notices = (await query('SELECT recipient_id,event_key,message,target FROM account_notifications')).rows;
  assert.equal(notices.length, 8);
  for (const [stage, days] of [['30', 30], ['14', 14], ['7', 7]]) {
    const key = `permit:1:${year}:${stage}`;
    const prefix = `Test property: permit expires in ${days} days (${year}-12-31).`;
    assert.equal(
      notices.find(row => Number(row.recipient_id) === 7 && row.event_key === key)?.message,
      prefix + ' Upload the renewal for review.',
    );
    const admin = notices.find(row => Number(row.recipient_id) === 9 && row.event_key === key);
    assert.equal(admin?.message, prefix + " Review the owner's renewal when submitted.");
    assert.deepEqual(admin.target, { type: 'property', recordId: 1 });
  }
  const expired = notices.find(row => Number(row.recipient_id) === 9 && row.event_key.endsWith(':expired'));
  assert.equal(expired?.message, `Test property: permit expired on ${year}-12-31. New bookings and visits are paused. Review the owner's renewal when submitted.`);
  assert.equal(
    (await query("SELECT * FROM property_permit_events WHERE action LIKE 'reminder_%'")).rowCount,
    4,
  );
});
test('admin inbox fixes old permit reminder wording while preserving its read state', async () => {
  const message = `Test property: permit expires in 29 days (${year}-12-31). Upload the renewal for review.`;
  const { rows: stored } = await query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target,read_at)
     VALUES (9,$1,'property',1,$2,'{"type":"property","recordId":1}',NOW()),
            (7,$1,'property',1,$2,'{"type":"property","recordId":1}',NULL),
            (9,'permit-submission:99','property',1,'Test property: permit renewal ready for review.',
             '{"type":"property","recordId":1}',NULL)
     RETURNING id,recipient_id,created_at`,
    [`permit:1:${year}:30`, message],
  );
  const adminResponse = await request('GET', '/notifications', null, 9, 'admin');
  assert.equal(adminResponse.status, 200);
  const adminReminder = adminResponse.body.find(row => row.id === Number(stored[0].id));
  assert.equal(adminReminder?.message, `Test property: permit expires in 29 days (${year}-12-31). Review the owner's renewal when submitted.`);
  assert.equal(adminReminder.read, true);
  assert.equal(adminReminder.createdAt, stored[0].created_at.toISOString());
  assert.equal(adminReminder.tab, 'properties');
  assert.deepEqual(adminReminder.target, { type: 'property', recordId: 1 });
  assert.equal(adminResponse.body.find(row => row.id === Number(stored[2].id))?.message,
    'Test property: permit renewal ready for review.');

  const ownerResponse = await request('GET', '/notifications');
  assert.equal(ownerResponse.status, 200);
  assert.equal(ownerResponse.body.find(row => row.id === Number(stored[1].id))?.message, message);
  assert.equal((await query('SELECT count(*)::int AS count FROM account_notifications')).rows[0].count, 3);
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
test('expiry never changes accepted bookings, active leases, payments or access to their records', async () => {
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
  await compliance().tick({ query, connect });
  assert.equal((await query('SELECT status FROM bookings')).rows[0].status, 'confirmed');
  assert.equal((await query('SELECT status FROM leases')).rows[0].status, 'active');
  assert.equal((await query('SELECT payment_status FROM payments')).rows[0].payment_status, 'paid');
  assert.equal((await request('GET', '/bookings', null, 1, 'tenant')).body.length, 1);
  assert.equal((await request('GET', '/leases', null, 1, 'tenant')).status, 200);
  assert.equal((await request('GET', '/payments', null, 1, 'tenant')).status, 200);
});

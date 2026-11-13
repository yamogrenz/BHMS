process.env.KALIRENT_DATABASE_ADMIN = '1'; // Isolated fixture schemas require the migration role.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const express = require('express'),
  jwt = require('jsonwebtoken'),
  sharp = require('sharp');
const pool = require('../../src/config/database'),
  { randomUUID } = require('node:crypto');
const schema = 'kalirent_reservation_test_' + randomUUID().replaceAll('-', '');
let server, origin, proof;
const secret = process.env.JWT_SECRET;
async function connect() {
  const client = await pool.connect();
  await client.query(`SET search_path=${schema}`);
  return client;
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
  assert(/^kalirent_reservation_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,profile_image TEXT,phone_number TEXT,is_active BOOLEAN DEFAULT TRUE,public_id UUID DEFAULT gen_random_uuid());
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT,status TEXT,gcash_account_name TEXT,gcash_number TEXT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT,status TEXT,capacity INTEGER,monthly_rate NUMERIC,security_deposit NUMERIC,deposit_months SMALLINT DEFAULT 0,description TEXT,gender_preference TEXT,is_furnished BOOLEAN);
 CREATE TABLE bookings(id BIGSERIAL PRIMARY KEY,booking_reference TEXT UNIQUE,room_id BIGINT REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),move_in_date DATE,move_out_date DATE,number_of_occupants INT DEFAULT 1,length_of_stay_months INT,primary_purpose TEXT,house_rules_accepted BOOLEAN,monthly_rate NUMERIC,deposit_amount NUMERIC,deposit_months SMALLINT DEFAULT 0,notes TEXT,status TEXT DEFAULT 'pending',created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE leases(id BIGSERIAL PRIMARY KEY,booking_id BIGINT UNIQUE REFERENCES bookings(id),tenant_id BIGINT REFERENCES users(id),owner_id BIGINT REFERENCES users(id),room_id BIGINT REFERENCES rooms(id),start_date DATE,end_date DATE,monthly_rate NUMERIC,status TEXT DEFAULT 'active',rent_due_timing TEXT DEFAULT 'lease_start',rent_due_date DATE);
 CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id),amount NUMERIC,payment_for TEXT,payment_method TEXT,reference_number TEXT,payment_status TEXT,submitted_by_role TEXT,proof_image TEXT,review_note TEXT,reviewed_by BIGINT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),gcash_account_name TEXT,gcash_number TEXT,rent_month DATE,gateway_livemode BOOLEAN,payment_provider TEXT,receipt_group_id UUID);
 CREATE TABLE images(id BIGSERIAL PRIMARY KEY,room_id BIGINT,image_type TEXT,file_url TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,UNIQUE(recipient_id,event_key));`);
  await query(
    fs.readFileSync(
      path.join(__dirname, '../../database/migrations/20261106-customer-support.sql'),
      'utf8',
    ),
  );
  await query(
    fs.readFileSync(
      path.join(__dirname, '../../database/migrations/20261112-booking-reservation-payments.sql'),
      'utf8',
    ),
  );
  require.cache[require.resolve('../../src/config/database')].exports = { query, connect };
  process.env.JWT_SECRET = 'reservation-integration-only';
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use('/bookings', require('../../src/features/bookings/bookings.routes'));
  app.use('/rooms', require('../../src/features/rooms/rooms.routes'));
  app.use('/payments', require('../../src/features/payments/tenant-payments.routes'));
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  app.use((error, _req, res, _next) => res.status(500).json({ message: error.message }));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  proof =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
        .png()
        .toBuffer()
    ).toString('base64');
});
beforeEach(async () => {
  await query(
    'TRUNCATE account_notifications,support_messages,support_reads,support_tickets,reservation_audit_events,images,payments,leases,bookings,rooms,boarding_houses,users RESTART IDENTITY CASCADE',
  );
  await query(`INSERT INTO users(id,full_name,email,role) VALUES(1,'Tenant one','one@example.test','tenant'),(2,'Tenant two','two@example.test','tenant'),(7,'Owner','owner@example.test','owner'),(8,'Other owner','other@example.test','owner'),(9,'Admin','admin@example.test','admin');
 INSERT INTO boarding_houses(id,owner_id,name,status,gcash_account_name,gcash_number) VALUES(1,7,'Test property','approved','Test owner','09171234567');
 INSERT INTO rooms(id,boarding_house_id,room_number,room_type,status,capacity,monthly_rate,security_deposit,reservation_fee_cents) VALUES(1,1,'101','single','available',1,1500,0,50000);`);
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  assert(/^kalirent_reservation_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await pool.end();
  if (secret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = secret;
});
async function request(method, url, body, sub = 7, role = 'owner') {
  const response = await fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
async function apply(tenant = 1, extra = {}) {
  const room = (await query('SELECT * FROM rooms WHERE id=1')).rows[0];
  return request(
    'POST',
    '/bookings',
    {
      roomId: 1,
      moveInDate: '2099-12-01',
      isOpenEnded: true,
      primaryPurpose: 'student',
      houseRulesAccepted: true,
      reservationAccepted: true,
      reservationQuote: require('../../src/features/bookings/reservation-rules').quote(room),
      ...extra,
    },
    tenant,
    'tenant',
  );
}
async function pending(tenant = 1) {
  const r = await apply(tenant);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
async function accept(id) {
  return request('PUT', '/bookings/' + id, { status: 'confirmed' });
}
async function held() {
  const b = await pending(),
    r = await accept(b.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
async function record(id, sub = 7, role = 'owner') {
  return request(
    'POST',
    `/bookings/${id}/reservation/record`,
    { confirmAction: true, receivedConfirmed: true, amount: 500, paymentMethod: 'cash' },
    sub,
    role,
  );
}
async function paid() {
  const b = await held(),
    r = await record(b.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return b;
}
async function state(id) {
  return (
    await query(
      "SELECT *,to_char(move_in_date,'YYYY-MM-DD') AS move_in_date FROM bookings WHERE id=$1",
      [id],
    )
  ).rows[0];
}
const cancel = (id, sub = 1, role = 'tenant') =>
  request(
    'POST',
    `/bookings/${id}/reservation/cancel`,
    { confirmAction: true, note: 'Change of plans' },
    sub,
    role,
  );
const lifecycle = () => require('../../src/features/bookings/reservation-payments');
test('a delayed unconfirmed stay can be cancelled and its money refunded even under a non-refundable policy',async()=>{
  await query("UPDATE rooms SET reservation_refund_policy='non_refundable'");const b=await held();
  await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'cash',proofImage:proof},1,'tenant');
  await query("UPDATE bookings SET move_in_date='2000-01-01' WHERE id=$1",[b.id]);
  assert.equal((await cancel(b.id)).status,200);
  assert.equal((await request('POST',`/bookings/${b.id}/reservation/review`,{action:'approve',confirmAction:true,receivedConfirmed:true})).status,200);
  assert.equal((await state(b.id)).reservation_state,'refund_required');
  assert.equal((await query('SELECT * FROM leases')).rowCount,0);
});
test('declining an overdue receipt after the planned move-in releases the hold instead of extending it',async()=>{
  const b=await held();await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'cash',proofImage:proof},1,'tenant');
  await query("UPDATE bookings SET move_in_date='2000-01-01' WHERE id=$1",[b.id]);
  assert.equal((await request('POST',`/bookings/${b.id}/reservation/review`,{action:'decline',confirmAction:true,note:'No matching funds received'})).status,200);
  assert.equal((await state(b.id)).status,'expired');assert.equal((await apply(2)).status,201);
});
test('current fee and policy require explicit acceptance; stale quotes cannot create a request', async () => {
  assert.equal((await apply(1, { reservationAccepted: false })).status, 409);
  assert.equal((await apply(1, { reservationQuote: { feeCents: 1 } })).status, 409);
  assert.equal((await query('SELECT * FROM bookings')).rowCount, 0);
});
test('owner acceptance freezes receiving account, holds one spot and creates no lease', async () => {
  const b = await held();
  assert.equal(b.status, 'awaiting_payment');
  assert.equal(b.reservation_account_number, '09171234567');
  assert.equal((await query('SELECT * FROM leases')).rowCount, 0);
  const { occupancyJoin, occupancyFields } = require('../../src/features/rooms/room-occupancy');
  const inv = (await query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=1`))
    .rows[0];
  assert.equal(Number(inv.available_slots), 0);
  assert.equal(Number(inv.held_occupants), 1);
  assert.equal((await apply(2)).status, 409);
});
test('competing acceptances serialize on inventory and exactly one hold succeeds', async () => {
  const a = await pending(1),
    b = await pending(2);
  const results = await Promise.all([accept(a.id), accept(b.id)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await query("SELECT * FROM bookings WHERE status='awaiting_payment'")).rowCount, 1);
  assert.equal((await query('SELECT * FROM leases')).rowCount, 0);
  assert.equal((await query("SELECT * FROM bookings WHERE status='pending'")).rowCount, 1);
});

test('a pending applicant can be accepted after another temporary payment hold expires',async()=>{
  const first=await pending(1),second=await pending(2);assert.equal((await accept(first.id)).status,200);
  assert.equal((await accept(second.id)).status,409);assert.equal((await state(second.id)).status,'pending');
  await query("UPDATE bookings SET reservation_expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[first.id]);
  assert.equal((await accept(second.id)).status,200);assert.equal((await state(second.id)).status,'awaiting_payment');
});

test('verified reservation payment confirms only its own booking and preserves other pending applicants',async()=>{
  await query('UPDATE rooms SET capacity=5 WHERE id=1');const first=await pending(1),second=await pending(2);
  assert.equal((await accept(first.id)).status,200);assert.equal((await state(second.id)).status,'pending');
  assert.equal((await record(first.id)).status,200);assert.equal((await state(first.id)).status,'confirmed');assert.equal((await state(second.id)).status,'pending');
  assert.equal((await accept(second.id)).status,200);
});
test('snapshotted tenant policy is unchanged by later owner edits', async () => {
  const b = await held();
  await query(
    "UPDATE rooms SET reservation_refund_policy='non_refundable',reservation_fee_cents=10000",
  );
  const r = await record(b.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await cancel(b.id)).status, 200);
  assert.equal((await state(b.id)).reservation_state, 'refund_required');
});
test('actual received payment creates one lease, one income record, and an exact first-rent credit', async () => {
  const b = await paid();
  const saved = await state(b.id);
  assert.equal(saved.status, 'confirmed');
  assert.equal(Number(saved.reservation_credit_cents), 50000);
  assert.equal((await query('SELECT * FROM leases')).rowCount, 1);
  assert.equal((await query('SELECT * FROM payments')).rowCount, 1);
  assert.equal((await record(b.id)).status, 409);
  assert.equal((await query('SELECT * FROM leases')).rowCount, 1);
  const { invoiceGroups } = require('../../src/features/payments/monthly-bills');
  const lease = {
    ...saved,
    booking_id: b.id,
    owner_id: 7,
    monthly_rate: 1500,
    start_date: '2099-12-01',
    receipts: [],
  };
  assert.equal(invoiceGroups([lease], [], '2099-12-01')[0].items[0].amount, '1000.00');
  assert.equal(
    require('../../src/features/bookings/reservation-rules').creditForMonth(
      { ...saved, reservation_credit_month: '2099-12-01' },
      '2100-01',
    ),
    0,
  );
});
test('valid receipt holds inventory during review; repeated review cannot create duplicate payments or leases', async () => {
  const b = await held();
  const r = await request(
    'POST',
    `/bookings/${b.id}/reservation/receipt`,
    { amount: 500, paymentMethod: 'gcash', proofImage: proof },
    1,
    'tenant',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await state(b.id)).status, 'payment_review');
  assert.equal((await apply(2)).status, 409);
  const review = () =>
    request('POST', `/bookings/${b.id}/reservation/review`, {
      action: 'approve',
      confirmAction: true,
      receivedConfirmed: true,
    });
  assert.equal((await review()).status, 200);
  assert.equal((await review()).status, 409);
  assert.equal((await query('SELECT * FROM leases')).rowCount, 1);
});
test('receipt decline requires reason and gives the tenant a fresh payment window', async () => {
  const b = await held();
  await request(
    'POST',
    `/bookings/${b.id}/reservation/receipt`,
    { amount: 500, paymentMethod: 'cash', proofImage: proof },
    1,
    'tenant',
  );
  const r = await request('POST', `/bookings/${b.id}/reservation/review`, {
    action: 'decline',
    confirmAction: true,
    note: 'No matching transfer',
  });
  assert.equal(r.status, 200);
  assert.equal((await state(b.id)).status, 'awaiting_payment');
  assert.equal(
    (await query('SELECT payment_status FROM payments')).rows[0].payment_status,
    'failed',
  );
});
test('unpaid deadlines expire and release inventory; late received money requires refund without reviving a hold', async () => {
  const b = await held();
  await query("UPDATE bookings SET reservation_expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1", [
    b.id,
  ]);
  await lifecycle().tick({ query, connect });
  assert.equal((await state(b.id)).status, 'expired');
  assert.equal((await apply(2)).status, 201);
  const r = await record(b.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await state(b.id)).reservation_state, 'refund_required');
  assert.equal((await query('SELECT * FROM leases')).rowCount, 0);
});
test('review deadlines create one Support escalation and preserve the reservation hold', async () => {
  const b = await held();
  await request(
    'POST',
    `/bookings/${b.id}/reservation/receipt`,
    { amount: 500, paymentMethod: 'cash', proofImage: proof },
    1,
    'tenant',
  );
  await query(
    "UPDATE bookings SET reservation_review_due_at=NOW()-INTERVAL '1 minute' WHERE id=$1",
    [b.id],
  );
  await lifecycle().tick({ query, connect });
  await lifecycle().tick({ query, connect });
  assert.equal((await query('SELECT * FROM support_tickets')).rowCount, 1);
  assert.equal(
    (await query("SELECT * FROM account_notifications WHERE kind='support'")).rowCount,
    2,
  );
  assert.equal((await state(b.id)).status, 'payment_review');
});
for (const policy of ['refundable', 'non_refundable'])
  for (const byOwner of [false, true])
    test(
      policy +
        ' cancellation by ' +
        (byOwner ? 'owner' : 'tenant') +
        ' keeps payment history and follows accepted terms',
      async () => {
        await query('UPDATE rooms SET reservation_refund_policy=$1', [policy]);
        const b = await paid();
        const r = await cancel(b.id, byOwner ? 7 : 1, byOwner ? 'owner' : 'tenant');
        assert.equal(r.status, 200, JSON.stringify(r.body));
        const saved = await state(b.id);
        assert.equal(
          saved.reservation_state,
          byOwner || policy === 'refundable' ? 'refund_required' : 'forfeited',
        );
        assert.equal(Number(saved.reservation_credit_cents), 0);
        assert.equal((await query('SELECT status FROM leases')).rows[0].status, 'cancelled');
        assert.equal((await query('SELECT * FROM payments')).rowCount, 1);
      },
    );
test('full refund requires actual-money confirmation, reference, permission and an audited state transition', async () => {
  const b = await paid();
  await cancel(b.id, 7, 'owner');
  const endpoint = `/bookings/${b.id}/reservation/refund`,
    body = {
      confirmAction: true,
      refundedConfirmed: true,
      referenceNumber: 'REF123',
      note: 'Funds returned in full',
    };
  assert.equal((await request('POST', endpoint, body, 8, 'owner')).status, 404);
  assert.equal(
    (await request('POST', endpoint, { ...body, refundedConfirmed: false })).status,
    400,
  );
  assert.equal((await request('POST', endpoint, body)).status, 200);
  assert.equal((await request('POST', endpoint, body)).status, 409);
  assert.equal((await state(b.id)).reservation_state, 'refunded');
  assert.equal(
    (await query('SELECT payment_status FROM payments')).rows[0].payment_status,
    'refunded',
  );
});
test('tenant cannot verify their own money and legacy payment routes cannot bypass reservation review', async () => {
  const b = await held();
  await request(
    'POST',
    `/bookings/${b.id}/reservation/receipt`,
    { amount: 500, paymentMethod: 'cash', proofImage: proof },
    1,
    'tenant',
  );
  const p = (await query('SELECT id FROM payments')).rows[0];
  assert.equal(
    (
      await request(
        'POST',
        `/bookings/${b.id}/reservation/review`,
        { action: 'approve', confirmAction: true, receivedConfirmed: true },
        1,
        'tenant',
      )
    ).status,
    403,
  );
  assert.equal((await request('PUT', '/payments/' + p.id, { paymentStatus: 'paid' })).status, 409);
  assert.equal((await state(b.id)).status, 'payment_review');
});
test('unavailable property requires a full refund instead of confirming paid inventory', async () => {
  const b = await held();
  await query("UPDATE boarding_houses SET status='suspended'");
  const r = await record(b.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await state(b.id)).reservation_state, 'refund_required');
  assert.equal((await query('SELECT * FROM leases')).rowCount, 0);
});
test('agreed dates and occupant count cannot be edited through the legacy route', async () => {
  const b = await held();
  assert.equal(
    (
      await request(
        'PUT',
        '/bookings/' + b.id,
        { moveInDate: '2098-01-01', numberOfOccupants: 10 },
        1,
        'tenant',
      )
    ).status,
    409,
  );
  assert.equal((await state(b.id)).number_of_occupants, 1);
});
test('owner room settings validate the fee cap and cancellation policy and reject another owner', async () => {
  assert.equal((await request('PUT', '/rooms/1', { reservationFee: 1501 })).status, 400);
  assert.equal(
    (await request('PUT', '/rooms/1', { reservationFee: 500, reservationRefundPolicy: 'unknown' }))
      .status,
    400,
  );
  assert.equal((await request('PUT', '/rooms/1', { reservationFee: 500 }, 8, 'owner')).status, 403);
  const saved = await request('PUT', '/rooms/1', {
    reservationFee: 250,
    reservationRefundPolicy: 'non_refundable',
    reservationHoldHours: 12,
    reservationPolicyNote: 'Contact the owner for arrival details.',
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(Number(saved.body.reservation_fee_cents), 25000);
  assert.equal(saved.body.reservation_hold_hours, 12);
});
test('first rent accepts only the reduced balance while subsequent months retain full rent', async () => {
  const b = await paid(),
    body = {
      bookingId: b.id,
      amount: 1000,
      paymentFor: 'rent',
      paymentMethod: 'cash',
      rentMonth: '2099-12',
      proofImage: proof,
    };
  assert.equal(
    (await request('POST', '/payments', { ...body, amount: 1500 }, 1, 'tenant')).status,
    400,
  );
  const first = await request('POST', '/payments', body, 1, 'tenant');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(Number(first.body.amount), 1000);
  const next = await request(
    'POST',
    '/payments',
    { ...body, amount: 1500, rentMonth: '2100-01' },
    1,
    'tenant',
  );
  assert.equal(next.status, 201, JSON.stringify(next.body));
  assert.equal(
    (await cancel(b.id)).status,
    409,
    'Rent payments must be resolved before cancelling a paid reservation.',
  );
});
test('cancelling while a receipt is under review still follows the accepted non-refundable policy', async () => {
  await query("UPDATE rooms SET reservation_refund_policy='non_refundable'");
  const b = await held();
  await request(
    'POST',
    `/bookings/${b.id}/reservation/receipt`,
    { amount: 500, paymentMethod: 'cash', proofImage: proof },
    1,
    'tenant',
  );
  assert.equal((await cancel(b.id)).status, 200);
  const r = await request('POST', `/bookings/${b.id}/reservation/review`, {
    action: 'approve',
    confirmAction: true,
    receivedConfirmed: true,
  });
  assert.equal(r.status, 200);
  assert.equal((await state(b.id)).reservation_state, 'forfeited');
  assert.equal((await query('SELECT * FROM leases')).rowCount, 0);
});

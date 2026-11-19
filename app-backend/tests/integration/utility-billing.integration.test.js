const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const originalSecret = process.env.JWT_SECRET;
let client, server, url;
let proof;
before(async () => {
  proof =
    'data:image/png;base64,' +
    (
      await require('sharp')({
        create: { width: 20, height: 20, channels: 3, background: '#ffffff' },
      })
        .png()
        .toBuffer()
    ).toString('base64');
  client = await pool.connect();
  await client.query(`SET search_path=pg_temp,public;
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT,gcash_account_name TEXT,gcash_number TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT,capacity INTEGER);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,room_id BIGINT,tenant_id BIGINT,status TEXT,booking_reference TEXT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,room_id BIGINT,tenant_id BIGINT,booking_id BIGINT,status TEXT,start_date DATE,end_date DATE);
    CREATE TEMP TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id),amount NUMERIC(12,2),payment_for TEXT,payment_method TEXT,reference_number TEXT,
      payment_status VARCHAR(20),submitted_by_role TEXT,rent_month DATE,proof_image TEXT,gcash_account_name TEXT,gcash_number TEXT,
      payment_provider TEXT,review_note TEXT,reviewed_at TIMESTAMPTZ,reviewed_by BIGINT,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
    INSERT INTO users VALUES(2,'Tenant A','a@example.test',NULL),(3,'Tenant B','b@example.test',NULL),(4,'Tenant C','c@example.test',NULL),(5,'Future tenant','d@example.test',NULL),(6,'Invited tenant','e@example.test',NULL),(7,'Owner','o@example.test',NULL),(8,'Other owner','other@example.test',NULL),(9,'Moved out','out@example.test',NULL);
    INSERT INTO boarding_houses VALUES(1,7,'Garden House','Owner','09123456789'),(2,8,'Other House',NULL,NULL);
    INSERT INTO rooms VALUES(1,1,'101',5),(2,1,'102',5),(3,2,'201',5);
    INSERT INTO bookings VALUES(11,1,2,'confirmed','B11'),(12,1,3,'checked_in','B12'),(13,1,4,'confirmed','B13'),(14,1,5,'confirmed','B14'),(15,1,6,'confirmed','B15'),(16,1,9,'confirmed','B16'),(17,1,5,'pending','B17'),(18,1,2,'checked_in','B18');`);
  const migration = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/20261031-room-utility-billing.sql'),
      'utf8',
    )
    .replaceAll('CREATE TABLE IF NOT EXISTS room_', 'CREATE TEMP TABLE IF NOT EXISTS room_');
  await client.query(migration);
  await client.query(migration);
  await client.query(
    fs
      .readFileSync(
        path.join(__dirname, '../../database/migrations/20261113-zzz-utility-bill-photos.sql'),
        'utf8',
      )
      .replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'),
  );
  const persistence = await client.query(
    "SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['room_utility_bills'::regclass,'room_utility_charges'::regclass,'payments'::regclass])",
  );
  assert(persistence.rows.every((row) => row.relpersistence === 't'));
  const run = (...args) => client.query(...args);
  const database = { query: run, connect: async () => ({ query: run, release() {} }) };
  await require('../helpers/receiving-account-fixture')((sql,args)=>client.query(sql,args));
  const filename = require.resolve('../../src/shared/http-helpers');
  require.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports: {
      db: database,
      isAdmin: (user) => user.role === 'admin',
      getBookingWithAccess: async (id) =>
        (
          await run(
            'SELECT b.*,bh.owner_id FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1',
            [id],
          )
        ).rows[0],
    },
  };
  process.env.JWT_SECRET = 'utility-billing-integration-test';
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = `http://127.0.0.1:${server.address().port}/payments`;
});
beforeEach(async () => {
  await client.query(`TRUNCATE payments,room_utility_bill_photos,room_utility_charges,room_utility_bills,leases RESTART IDENTITY;
    INSERT INTO leases VALUES(21,1,2,11,'active',CURRENT_DATE-5,NULL),(22,1,3,12,'active',CURRENT_DATE-5,NULL),(23,1,4,13,'active',CURRENT_DATE-5,NULL),
    (24,1,5,14,'active',CURRENT_DATE+5,NULL),(25,1,6,15,'pending_verification',CURRENT_DATE-5,NULL),
    (26,1,9,16,'active',CURRENT_DATE-5,(NOW() AT TIME ZONE 'Asia/Manila')::date),(27,1,5,17,'active',CURRENT_DATE-5,NULL),
    (28,1,2,18,'active',CURRENT_DATE-2,NULL);`);
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
const request = (suffix = '', method = 'GET', body, role = 'owner', sub = 7) =>
  fetch(url + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ role, sub }, process.env.JWT_SECRET),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
async function result(response, status) {
  const value = await response.json();
  assert.equal(response.status, status, JSON.stringify(value));
  return value;
}
const bill = {
  roomId: 1,
  billingMonth: '2026-10',
  electricity: '1000',
  water: '500',
  expectedTenantIds: [2, 3, 4],
};
const issue = (overrides = {}) => request('/utilities', 'POST', { ...bill, ...overrides });
const receipt = (id = 1, extra = {}) =>
  request(
    '/utilities/charges/' + id + '/receipt',
    'POST',
    { paymentMethod: 'gcash', proofImage: proof, ...extra },
    'tenant',
    2,
  );

test('owner attaches normalized bill photos without altering charges; only owner and issued tenants can read them', async () => {
  const created = await result(await issue({ photos: { electricity: proof, water: proof } }), 201);
  const charges = await result(await request('/utilities'), 200);
  assert.equal(charges.length, 3);
  assert(charges.every((c) => +c.amount === 500));
  assert(charges[0].electricity_receipt_url.endsWith('/photos/electricity'));
  assert(charges[0].water_receipt_url.endsWith('/photos/water'));
  assert(!JSON.stringify(charges).includes('base64'));
  const photoPath = '/utilities/bills/' + created.id + '/photos/electricity';
  for (const [role, sub] of [
    ['owner', 7],
    ['tenant', 2],
    ['tenant', 3],
    ['tenant', 4],
  ]) {
    const response = await request(photoPath, 'GET', undefined, role, sub);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('content-type'), 'image/webp');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal((await require('sharp')(bytes).metadata()).format, 'webp');
  }
  for (const [role, sub] of [
    ['owner', 8],
    ['tenant', 5],
    ['tenant', 6],
    ['tenant', 9],
  ])
    assert.equal((await request(photoPath, 'GET', undefined, role, sub)).status, 404);
  assert.equal((await request(photoPath, 'GET', undefined, 'admin', 7)).status, 403);
  assert.equal((await fetch(url + photoPath)).status, 401);
  await client.query("UPDATE leases SET status='ended' WHERE tenant_id=2");
  assert.equal(
    (await request(photoPath, 'GET', undefined, 'tenant', 2)).status,
    200,
    'Issued tenants retain historical bill access after move-out',
  );
  assert.equal(Number((await client.query('SELECT count(*) FROM payments')).rows[0].count), 0);
  await result(await issue({ photos: { electricity: proof } }), 409);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM room_utility_bill_photos')).rows[0].count),
    2,
  );
});

test('invalid utility bill photos are rejected atomically before any bill or charge exists', async () => {
  const bad = 'data:image/png;base64,' + Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
  for (const photos of [
    null,
    [],
    { video: proof },
    { electricity: 'data:image/svg+xml;base64,PHN2Zy8+' },
    { electricity: proof, water: 'data:image/png;base64,aW52YWxpZA==' },
    { water: bad },
  ]) {
    await result(await issue({ photos }), 400);
    for (const table of ['room_utility_bills', 'room_utility_charges', 'room_utility_bill_photos'])
      assert.equal(Number((await client.query('SELECT count(*) FROM ' + table)).rows[0].count), 0);
  }
});
test('owner rooms count distinct current tenants, excluding vacancies, future, pending, invited and move-outs', async () => {
  const rooms = await result(await request('/utilities/rooms'), 200);
  assert.deepEqual(
    rooms.map((room) => Number(room.id)),
    [1, 2],
  );
  assert.deepEqual(
    rooms[0].tenants.map((tenant) => Number(tenant.tenant_id)),
    [2, 3, 4],
  );
  assert.equal(Number(rooms[0].tenants[0].booking_id), 18);
  assert.equal(rooms[1].tenants.length, 0);
});
test('one monthly room bill creates three exact charges without creating receipts or marking rent paid', async () => {
  const issued = await result(await issue(), 201);
  assert.equal(issued.tenant_count, 3);
  const charges = await result(await request('/utilities'), 200);
  assert.equal(charges.length, 3);
  assert(
    charges.every((charge) => Number(charge.amount) === 500 && charge.payment_status === 'unpaid'),
  );
  assert.equal(
    charges.reduce((sum, c) => sum + Number(c.electricity_cents), 0),
    100000,
  );
  assert.equal(
    charges.reduce((sum, c) => sum + Number(c.water_cents), 0),
    50000,
  );
  assert.equal((await client.query('SELECT * FROM payments')).rowCount, 0);
});
test('duplicate monthly bills, vacant rooms, invalid totals and stale participant reviews never double-charge', async () => {
  await result(await issue({ expectedTenantIds: [2, 3] }), 409);
  await result(await issue({ roomId: 2 }), 409);
  await result(await issue({ water: -1 }), 400);
  await result(await issue(), 201);
  await result(await issue(), 409);
  assert.equal((await client.query('SELECT * FROM room_utility_bills')).rowCount, 1);
  assert.equal((await client.query('SELECT * FROM room_utility_charges')).rowCount, 3);
});
test('owner and tenant scopes prevent viewing or issuing charges for other accounts', async () => {
  await result(await issue(), 201);
  await result(await request('/utilities', 'POST', bill, 'tenant', 2), 403);
  await result(await request('/utilities', 'POST', bill, 'owner', 8), 404);
  assert.equal((await result(await request('/utilities', 'GET', null, 'owner', 8), 200)).length, 0);
  const own = await result(await request('/utilities', 'GET', null, 'tenant', 2), 200);
  assert.equal(own.length, 1);
  assert.equal(Number(own[0].tenant_id), 2);
  await result(await request('/utilities/charges/2', 'GET', null, 'tenant', 2), 404);
  await result(await receipt(2), 404);
});
test('tenant receipt uses immutable server amount and billing month, even after moving out', async () => {
  await result(await issue(), 201);
  await client.query("UPDATE leases SET status='ended' WHERE tenant_id=2");
  await result(await receipt(1, { amount: 1, rentMonth: '2001-01', bookingId: 12 }), 201);
  const p = (await client.query('SELECT * FROM payments')).rows[0];
  assert.equal(p.amount, '500.00');
  assert.equal(Number(p.booking_id), 18);
  assert.equal(p.payment_for, 'utility');
  assert.equal(p.payment_status, 'pending');
  assert.equal(p.paid_at, null);
  assert.equal(
    (
      await client.query(
        "SELECT to_char(rent_month,'YYYY-MM') AS month FROM payments WHERE id=$1",
        [p.id],
      )
    ).rows[0].month,
    '2026-10',
  );
  await result(await receipt(), 409);
});
test('owner verifies utility receipt using existing review flow; decline permits resubmission and paid prevents duplicates', async () => {
  await result(await issue(), 201);
  await result(await receipt(), 201);
  await result(await request('/1', 'PUT', { paymentStatus: 'paid' }), 400);
  await result(
    await request('/1', 'PUT', { paymentStatus: 'paid', receiptConfirmed: true }, 'owner', 8),
    403,
  );
  await result(
    await request('/1', 'PUT', { paymentStatus: 'failed', reviewNote: 'Receipt is not readable.' }),
    200,
  );
  await result(await receipt(), 201);
  await result(await request('/2', 'PUT', { paymentStatus: 'paid', receiptConfirmed: true }), 200);
  const charges = await result(await request('/utilities', 'GET', null, 'tenant', 2), 200);
  assert.equal(charges[0].payment_status, 'paid');
  assert.equal(Number(charges[0].payment_id), 2);
  await result(await receipt(), 409);
});
test('invalid receipt images are rejected before creating a payment', async () => {
  await result(await issue(), 201);
  await result(await receipt(1, { proofImage: 'data:image/png;base64,ZmFrZQ==' }), 400);
  assert.equal((await client.query('SELECT * FROM payments')).rowCount, 0);
});
test('issued shares stay fixed after a tenant leaves and unpaid charges remain accessible', async () => {
  await result(await issue(), 201);
  await client.query("UPDATE leases SET status='ended' WHERE tenant_id=3");
  const charges = await result(await request('/utilities', 'GET', null, 'tenant', 3), 200);
  assert.equal(charges.length, 1);
  assert.equal(charges[0].amount, '500.00');
  assert.equal(charges[0].tenant_count, 3);
});
test('transaction rolls back the entire bill when a charge cannot be persisted', async () => {
  await client.query(
    'ALTER TABLE room_utility_charges ADD CONSTRAINT fixture_failure CHECK(tenant_id<>3)',
  );
  try {
    await result(await issue({ photos: { electricity: proof, water: proof } }), 500);
    assert.equal((await client.query('SELECT * FROM room_utility_bill_photos')).rowCount, 0);
    assert.equal((await client.query('SELECT * FROM room_utility_bills')).rowCount, 0);
    assert.equal((await client.query('SELECT * FROM room_utility_charges')).rowCount, 0);
  } finally {
    await client.query('ALTER TABLE room_utility_charges DROP CONSTRAINT fixture_failure');
  }
});

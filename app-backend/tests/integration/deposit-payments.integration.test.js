const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express'),
  jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const schema = 'kalirent_deposit_test_' + randomUUID().replaceAll('-', '');
const previousSecret = process.env.JWT_SECRET;
let origin, server, proof;
async function connect() {
  const client = await pool.connect();
  await client.query(`SET search_path=${schema}`);
  return client;
}
async function query(sql, values) {
  const client = await connect();
  try {
    return await client.query(sql, values);
  } finally {
    client.release();
  }
}
before(async () => {
  assert(/^kalirent_deposit_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT,gcash_account_name TEXT,gcash_number TEXT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
 CREATE TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,status TEXT,booking_reference TEXT,deposit_amount NUMERIC(12,2),deposit_months SMALLINT);
 CREATE TABLE leases(id BIGINT PRIMARY KEY,booking_id BIGINT,monthly_rate NUMERIC(12,2),start_date DATE,end_date DATE,status TEXT);
 CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT,amount NUMERIC(12,2),payment_for TEXT,payment_method TEXT,reference_number TEXT,
 payment_status TEXT,submitted_by_role TEXT,rent_month DATE,reviewed_by BIGINT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),
 review_note TEXT,proof_image TEXT,payment_provider TEXT,gateway_livemode BOOLEAN,provider_session_id TEXT,provider_payment_id TEXT,gcash_account_name TEXT,gcash_number TEXT);
 CREATE TABLE payment_audit_events(id BIGSERIAL PRIMARY KEY,payment_id BIGINT,actor_id BIGINT,action TEXT,from_status TEXT,to_status TEXT,note TEXT,created_at TIMESTAMPTZ);
 CREATE TABLE payment_gateway_attempts(id UUID,payment_id BIGINT,approved_at TIMESTAMPTZ);
 INSERT INTO users VALUES(2,'Tenant','tenant@example.test',NULL),(3,'Other tenant','other@example.test',NULL);
 INSERT INTO boarding_houses VALUES(1,7,'House','Owner','09171234567'),(2,8,'Other house',NULL,NULL);
 INSERT INTO rooms VALUES(1,1,'101'),(2,2,'201');
 INSERT INTO bookings VALUES(11,2,1,'confirmed','B11',4000,2),(12,3,2,'confirmed','B12',2000,1),(13,2,1,'pending','B13',2000,1),(14,2,1,'confirmed','B14',0,0),(15,2,1,'confirmed','B15',2000,1);
 INSERT INTO leases VALUES(21,11,2000,'2026-10-01',NULL,'active'),(22,12,2000,'2026-10-01',NULL,'active'),(23,13,2000,'2026-10-01',NULL,'active'),(24,14,2000,'2026-10-01',NULL,'active'),(25,15,2000,'2026-10-01',NULL,'pending_verification');`);
  await require('../helpers/receiving-account-fixture')(query);
  require.cache[require.resolve('../../src/config/database')].exports = { query, connect };
  process.env.JWT_SECRET = 'deposit-integration-only';
  proof =
    'data:image/png;base64,' +
    (
      await require('sharp')({
        create: { width: 2, height: 2, channels: 3, background: '#ffffff' },
      })
        .png()
        .toBuffer()
    ).toString('base64');
  const app = express();
  app.use(express.json());
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port + '/payments';
});
beforeEach(async () => {
  await query('TRUNCATE payments RESTART IDENTITY');
  await query(
    "UPDATE bookings SET deposit_amount=4000,deposit_months=2 WHERE id=11; UPDATE leases SET status='active' WHERE id=21",
  );
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
async function request(path, body, sub = 2, role = 'tenant', method = body ? 'POST' : 'GET') {
  const response = await fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
const receipt = (extra) => ({ amount: 4000, paymentMethod: 'gcash', proofImage: proof, ...extra });
const cash = (extra) => ({
  amount: 4000,
  paymentMethod: 'cash',
  receivedConfirmed: true,
  ...extra,
});
test('accepted leases expose one-time deposit balances only to the correct tenant and owner', async () => {
  let r = await request('/deposits');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    r.body.map((x) => Number(x.booking_id)),
    [11],
  );
  assert.equal(r.body[0].amount, '4000.00');
  assert.equal(r.body[0].can_pay, true);
  r = await request('/deposits', undefined, 7, 'owner');
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.body.map((x) => Number(x.booking_id)),
    [11],
  );
  assert.equal((await request('/deposits/12')).status, 404);
  assert.equal((await request('/deposits/11', undefined, 8, 'owner')).status, 404);
  assert.equal((await request('/deposits', undefined, 9, 'admin')).status, 403);
});
test('tenant receipts are pending, require valid photos and use the stored requirement rather than the submitted amount', async () => {
  assert.equal(
    (await request('/deposits/11/receipt', receipt({ proofImage: 'not a photo' }))).status,
    400,
  );
  assert.equal((await request('/deposits/11/receipt', receipt({ amount: 1 }))).status, 409);
  const result = await request(
    '/deposits/11/receipt',
    receipt({ rentMonth: '2099-10', depositMonths: 0 }),
  );
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.payment_status, 'pending');
  assert.equal(result.body.payment_for, 'deposit');
  assert.equal(result.body.amount, '4000.00');
  assert.equal(result.body.rent_month, null);
  assert.equal(result.body.paid_at, null);
  assert.equal((await request('/deposits/11/receipt', receipt())).status, 409);
  assert.equal((await request('/deposits/11/record', cash(), 7, 'owner')).status, 409);
});
test('owner reviews require receipt confirmation; declined deposits can be resubmitted and paid deposits cannot', async () => {
  let r = await request('/deposits/11/receipt', receipt());
  const id = r.body.id;
  assert.equal((await request('/' + id, { paymentStatus: 'paid' }, 7, 'owner', 'PUT')).status, 400);
  assert.equal(
    (await request('/' + id, { paymentStatus: 'failed' }, 7, 'owner', 'PUT')).status,
    400,
  );
  assert.equal(
    (
      await request(
        '/' + id,
        { paymentStatus: 'failed', reviewNote: 'Please provide the matching receipt.' },
        8,
        'owner',
        'PUT',
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        '/' + id,
        { paymentStatus: 'failed', reviewNote: 'Please provide the matching receipt.' },
        7,
        'owner',
        'PUT',
      )
    ).status,
    200,
  );
  r = await request('/deposits/11/receipt', receipt());
  assert.equal(r.status, 201);
  const second = r.body.id;
  r = await request(
    '/' + second,
    { paymentStatus: 'paid', receiptConfirmed: true },
    7,
    'owner',
    'PUT',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert(r.body.paid_at);
  const balance = (await request('/deposits/11')).body;
  assert.equal(balance.payment_status, 'paid');
  assert.equal(balance.can_pay, false);
  assert.equal(balance.amount, '0.00');
  assert.equal((await request('/deposits/11/record', cash(), 7, 'owner')).status, 409);
  assert.equal(
    (await query("SELECT count(*)::int AS count FROM payments WHERE payment_for='rent'")).rows[0]
      .count,
    0,
  );
});
test('owner-recorded cash deposits are paid without tenant uploads and retain the real reviewer', async () => {
  assert.equal((await request('/deposits/11/record', cash(), 8, 'owner')).status, 404);
  assert.equal((await request('/deposits/11/record', cash(), 2, 'tenant')).status, 403);
  assert.equal(
    (await request('/deposits/11/record', cash({ receivedConfirmed: false }), 7, 'owner')).status,
    400,
  );
  const r = await request(
    '/deposits/11/record',
    cash({ note: 'Cash received in person.' }),
    7,
    'owner',
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.payment_status, 'paid');
  assert.equal(r.body.submitted_by_role, 'owner');
  assert.equal(Number(r.body.reviewed_by), 7);
  assert.equal(r.body.proof_image, null);
  assert.equal(r.body.rent_month, null);
});
test('None, pending bookings and unclaimed invitations cannot collect deposits', async () => {
  for (const id of [13, 14, 15])
    assert(
      [404, 409].includes(
        (
          await request(
            '/deposits/' + id + '/receipt',
            receipt({ amount: id === 14 ? 4000 : 2000 }),
          )
        ).status,
      ),
    );
  assert.equal((await request('/deposits/12/receipt', receipt({ amount: 2000 }))).status, 404);
  assert.equal(
    (
      await request(
        '',
        { bookingId: 11, amount: 1, paymentFor: 'deposit', paymentMethod: 'cash' },
        7,
        'owner',
      )
    ).status,
    409,
  );
  assert.equal((await query('SELECT count(*)::int AS count FROM payments')).rows[0].count, 0);
});
test('concurrent tenant submissions and owner cash recording create only one payment', async () => {
  const results = await Promise.all([
    request('/deposits/11/receipt', receipt()),
    request('/deposits/11/record', cash(), 7, 'owner'),
    request('/deposits/11/receipt', receipt()),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal((await query('SELECT count(*)::int AS count FROM payments')).rows[0].count, 1);
});
test('documented refunds preserve the original deposit and do not create another deposit due', async () => {
  const paid = await request('/deposits/11/record', cash(), 7, 'owner');
  assert.equal(paid.status, 201);
  const refunded = await request(
    '/' + paid.body.id + '/refund',
    { confirmRefund: true, reason: 'Returned deposit after inspection.' },
    7,
    'owner',
  );
  assert.equal(refunded.status, 200, JSON.stringify(refunded.body));
  const state = (await request('/deposits/11')).body;
  assert.equal(state.payment_status, 'refunded');
  assert.equal(state.can_pay, false);
  assert.equal((await request('/deposits/11/receipt', receipt())).status, 409);
  assert.equal((await query('SELECT count(*)::int AS count FROM payments')).rows[0].count, 1);
});
test('existing partial deposit records count toward the balance and test payments do not', async () => {
  await query(
    "INSERT INTO payments(booking_id,amount,payment_for,payment_status,gateway_livemode) VALUES(11,1500,'deposit','paid',NULL),(11,4000,'deposit','paid',false),(11,2000,'rent','paid',NULL)",
  );
  const state = (await request('/deposits/11')).body;
  assert.equal(state.amount, '2500.00');
  assert.equal(state.can_pay, true);
  const result = await request('/deposits/11/record', cash({ amount: 2500 }), 7, 'owner');
  assert.equal(result.status, 201);
  assert.equal((await request('/deposits/11')).body.payment_status, 'paid');
});

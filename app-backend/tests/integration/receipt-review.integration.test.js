const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const originalSecret = process.env.JWT_SECRET;
let client, server, url;

before(async () => {
  client = await pool.connect();
  // Connection-local fixtures only: never update real rent payments or send notifications.
  await client.query(`SET search_path=pg_temp,public;
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,public_id UUID DEFAULT gen_random_uuid());
    INSERT INTO users(id) VALUES(2),(7);
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY, owner_id BIGINT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY, boarding_house_id BIGINT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY, room_id BIGINT, tenant_id BIGINT);
    CREATE TEMP TABLE payments(
      id BIGINT PRIMARY KEY, booking_id BIGINT, amount NUMERIC(12,2),
      payment_status VARCHAR(20) NOT NULL CHECK(payment_status IN ('pending','paid','failed','refunded')),
      submitted_by_role VARCHAR(20), rent_month DATE, proof_image TEXT,
      payment_provider VARCHAR(30), reference_number VARCHAR(100), review_note TEXT,
      reviewed_at TIMESTAMPTZ, paid_at TIMESTAMPTZ, reviewed_by BIGINT);
    INSERT INTO boarding_houses VALUES(1,7);
    INSERT INTO rooms VALUES(4,1);
    INSERT INTO bookings VALUES(11,4,2);`);
  const persistence = await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['boarding_houses'::regclass,'rooms'::regclass,'bookings'::regclass,'payments'::regclass])");
  assert.equal(persistence.rows.length, 4);
  assert(persistence.rows.every(row => row.relpersistence === 't'));
  const filename = require.resolve('../../src/config/database');
  require.cache[filename] = { id: filename, filename, loaded: true, exports: { query: (...args) => client.query(...args) } };
  process.env.JWT_SECRET = 'receipt-review-integration-test';
  const app = express();
  app.use(express.json());
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${server.address().port}/payments/1`;
});

beforeEach(async () => {
  await client.query('TRUNCATE pg_temp.payments');
  await client.query(`INSERT INTO pg_temp.payments(id,booking_id,amount,payment_status,submitted_by_role,rent_month,proof_image,reference_number)
    VALUES(1,11,2000,'pending','tenant','2026-10-01','test receipt','ORIGINAL123')`);
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
  if (client) client.release();
  await pool.end();
});
const request = (body, role = 'owner', sub = 7) => fetch(url, {
  method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` },
  body: JSON.stringify(body),
});
async function result(response, status) {
  const value = await response.json();
  assert.equal(response.status, status, JSON.stringify(value));
  return value;
}

test('owner confirms a receipt using the real PostgreSQL VARCHAR payment status column', async () => {
  const payment = await result(await request({ paymentStatus: 'paid', receiptConfirmed: true, reviewNote: ' Received and verified. ', referenceNumber: 'SPOOFED' }), 200);
  assert.equal(payment.payment_status, 'paid');
  assert.equal(payment.review_note, 'Received and verified.');
  assert.equal(payment.reference_number, 'ORIGINAL123');
  assert(payment.paid_at && payment.reviewed_at);
  assert.equal((await client.query('SELECT payment_status FROM pg_temp.payments WHERE id=1')).rows[0].payment_status, 'paid');
  await result(await request({ paymentStatus: 'paid', receiptConfirmed: true }), 409);
});

test('owner declines a receipt without setting paid_at', async () => {
  const payment = await result(await request({ paymentStatus: 'failed', reviewNote: 'Receipt does not match the rent.' }), 200);
  assert.equal(payment.payment_status, 'failed');
  assert.equal(payment.paid_at, null);
  assert(payment.reviewed_at);
});

test('admin can verify a receipt through the nullable owner scope', async () => {
  const payment = await result(await request({ paymentStatus: 'paid', receiptConfirmed: true }, 'admin', 9), 200);
  assert.equal(payment.payment_status, 'paid');
  assert(payment.paid_at);
});

test('receipt confirmation and ownership are still required', async () => {
  await result(await request({ paymentStatus: 'paid' }), 400);
  await result(await request({ paymentStatus: 'paid', receiptConfirmed: true }, 'owner', 8), 403);
  await result(await request({ paymentStatus: 'paid', receiptConfirmed: true }, 'tenant', 2), 403);
  assert.equal((await client.query('SELECT payment_status FROM pg_temp.payments WHERE id=1')).rows[0].payment_status, 'pending');
});

test('legacy manual payments cannot erase an owner approval by reopening the record', async () => {
  await client.query("UPDATE pg_temp.payments SET submitted_by_role='owner',rent_month=NULL");
  const paid = await result(await request({ paymentStatus: 'paid' }), 200);
  assert(paid.paid_at);
  await result(await request({ paymentStatus: 'refunded' }), 409);
  await result(await request({ paymentStatus: 'pending' }), 409);
  const stored=(await client.query('SELECT * FROM payments WHERE id=1')).rows[0];
  assert.equal(stored.payment_status,'paid');assert.equal(stored.paid_at.toISOString(),paid.paid_at);
});

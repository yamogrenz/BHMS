const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
let client, server, url, proof;
const originalSecret = process.env.JWT_SECRET;
before(async () => {
  client = await pool.connect();
  // Isolated connection-local fixtures. No real payments, tenant accounts or emails.
  await client.query(`SET search_path=pg_temp;
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT,gcash_account_name TEXT,gcash_number TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,status TEXT,booking_reference TEXT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,booking_id BIGINT,tenant_id BIGINT,room_id BIGINT,monthly_rate NUMERIC(12,2),start_date DATE,end_date DATE,status TEXT);
    CREATE TEMP TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id),amount NUMERIC(12,2),payment_for TEXT,payment_method TEXT,reference_number TEXT,
      payment_status TEXT,submitted_by_role TEXT,rent_month DATE,reviewed_by BIGINT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),
      review_note TEXT,proof_image TEXT,payment_provider TEXT,gateway_livemode BOOLEAN,provider_session_id TEXT,provider_payment_id TEXT,gcash_account_name TEXT,gcash_number TEXT);
    CREATE TEMP TABLE payment_audit_events(id BIGSERIAL PRIMARY KEY,payment_id BIGINT,actor_id BIGINT,action TEXT,from_status TEXT,to_status TEXT,note TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE payment_gateway_attempts(id UUID,payment_id BIGINT,approved_at TIMESTAMPTZ);
    INSERT INTO users VALUES(2,'Tenant','tenant@example.test',NULL),(3,'Other tenant','other@example.test',NULL),(7,'Owner','owner@example.test',NULL),(8,'Other owner','owner2@example.test',NULL);
    INSERT INTO boarding_houses VALUES(1,7,'Garden House','Owner','09123456789'),(2,8,'Other House',NULL,NULL);
    INSERT INTO rooms VALUES(1,1,'101'),(2,2,'201');
    INSERT INTO bookings VALUES(11,2,1,'confirmed','B11'),(12,3,2,'confirmed','B12'),(13,2,1,'pending','B13'),(14,2,1,'confirmed','B14');
    INSERT INTO leases VALUES(21,11,2,1,1500,'2026-10-01','2027-03-01','active'),(22,12,3,2,1000,'2026-10-01',NULL,'active'),
      (23,13,2,1,1500,'2026-10-01',NULL,'active'),(24,14,2,1,1500,'2026-10-01',NULL,'pending_verification');`);
  for (const name of [
    '20261031-room-utility-billing.sql',
    '20261113-zzz-utility-bill-photos.sql',
    '20261031-z-owner-recorded-payments.sql',
    '20261030-z-payment-audit-actors.sql',
  ]) {
    const sql = fs
      .readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8')
      .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS')
      .replaceAll('FUNCTION audit_payment_status', 'FUNCTION pg_temp.audit_payment_status');
    await client.query(sql);
    await client.query(sql);
  }
  await client.query(
    'CREATE TRIGGER payment_audit AFTER INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION pg_temp.audit_payment_status()',
  );
  assert(
    (await client.query("SELECT relpersistence FROM pg_class WHERE oid='payments'::regclass"))
      .rows[0].relpersistence === 't',
  );
  const db = {
    query: (...args) => client.query(...args),
    connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
  };
  await require('../helpers/receiving-account-fixture')((sql,args)=>client.query(sql,args));
  const filename = require.resolve('../../src/shared/http-helpers');
  require.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports: { db, isAdmin: (user) => user.role === 'admin' },
  };
  process.env.JWT_SECRET = 'owner-payment-integration-only';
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
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = 'http://127.0.0.1:' + server.address().port + '/payments';
});
beforeEach(async () => {
  await client.query(`TRUNCATE payments,payment_audit_events,room_utility_bill_photos,room_utility_charges,room_utility_bills RESTART IDENTITY;
    INSERT INTO room_utility_bills(id,room_id,owner_id,billing_month,electricity_cents,water_cents,tenant_count) VALUES(1,1,7,'2026-10-01',20000,10000,1);
    INSERT INTO room_utility_charges(id,bill_id,tenant_id,lease_id,booking_id,electricity_cents,water_cents) VALUES(1,1,2,21,11,20000,10000);`);
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
const request = (suffix = '/record', method = 'GET', body, role = 'owner', sub = 7) =>
  fetch(url + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ role, sub }, process.env.JWT_SECRET),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
async function result(response, status) {
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}
const cash = {
  bookingId: 11,
  rentMonth: '2026-10',
  amount: '1500.00',
  paymentFor: 'rent',
  paymentMethod: 'cash',
  receivedConfirmed: true,
};
const record = (overrides = {}) => request('/record', 'POST', { ...cash, ...overrides });

test('retired payment creation cannot bypass bill validation for owners or administrators', async () => {
  for (const role of ['owner', 'admin']) {
    for (const body of [
      { bookingId: 13, amount: 9999, paymentFor: 'rent', paymentMethod: 'cash' },
      { ...cash },
      { ...cash, paymentFor: 'utility' },
      { ...cash, paymentFor: 'other' },
    ]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await request('', 'POST', body, role, 7);
        assert.equal(response.status, 410);
        assert.equal((await response.json()).code, 'LEGACY_PAYMENT_RECORDING_REMOVED');
      }
    }
  }
  assert.equal((await client.query('SELECT count(*)::int AS count FROM payments')).rows[0].count, 0);
});
test('owner options contain only accepted owned leases and outstanding individual utility bills', async () => {
  const data = await result(await request(), 200);
  assert.deepEqual(
    data.leases.map((l) => Number(l.booking_id)),
    [11],
  );
  assert.equal(data.utilities.length, 1);
  await result(await request('/record', 'GET', undefined, 'tenant', 2), 403);
  await result(await request('/record', 'GET', undefined, 'owner', 8), 200).then((data) =>
    assert.deepEqual(
      data.leases.map((l) => Number(l.booking_id)),
      [12],
    ),
  );
});
test('cash rent is paid immediately without an upload, with the billing month and real owner audited', async () => {
  const payment = await result(
    await record({
      submitted_by_role: 'tenant',
      reviewed_by: 8,
      note: ' Cash received in person. ',
    }),
    201,
  );
  assert.equal(payment.payment_status, 'paid');
  assert.equal(payment.submitted_by_role, 'owner');
  assert.equal(Number(payment.reviewed_by), 7);
  assert.equal(payment.amount, '1500.00');
  assert.equal(payment.proof_image, null);
  assert(payment.paid_at && payment.reviewed_at);
  assert.equal(payment.rent_month.slice(0, 7), '2026-10');
  assert.equal(payment.review_note, 'Cash received in person.');
  const audit = (await client.query('SELECT * FROM payment_audit_events')).rows[0];
  assert.equal(Number(audit.actor_id), 7);
  assert.equal(audit.to_status, 'paid');
  const tenant = await result(await request('', 'GET', undefined, 'tenant', 2), 200);
  assert.equal(tenant[0].id, payment.id);
  assert.equal(tenant[0].rent_month, '2026-10');
  const balances = await result(await request(), 200);
  assert.equal(balances.balances[0].paid, '1500.00');
  await result(await record(), 409);
  assert.equal((await client.query('SELECT count(*) FROM payments')).rows[0].count, '1');
});
test('receipt submission after owner-recorded rent is rejected instead of charging the tenant twice', async () => {
  await result(await record(), 201);
  await result(
    await request(
      '',
      'POST',
      {
        bookingId: 11,
        amount: 1500,
        rentMonth: '2026-10',
        paymentMethod: 'cash',
        proofImage: proof,
      },
      'tenant',
      2,
    ),
    409,
  );
});
test('pending receipt must be reviewed; a different billing month can still be paid', async () => {
  await client.query(
    "INSERT INTO payments(booking_id,amount,payment_for,payment_status,submitted_by_role,rent_month) VALUES(11,1500,'rent','pending','tenant','2026-10-01')",
  );
  await result(await record(), 409);
  await result(await record({ rentMonth: '2026-11' }), 201);
});
test('legacy partial paid rent is completed using only the remaining balance', async () => {
  await client.query(
    "INSERT INTO payments(booking_id,amount,payment_for,payment_status,submitted_by_role,rent_month) VALUES(11,500,'rent','paid','owner','2026-10-01')",
  );
  await result(await record(), 409);
  await result(await record({ amount: '1000' }), 201);
  assert.equal((await result(await request(), 200)).balances[0].paid, '1500.00');
});
test('only own accepted leases, valid months, exact balances and actual received consent are accepted', async () => {
  for (const payload of [
    { receivedConfirmed: false },
    { receivedConfirmed: 'true' },
    { amount: '1500.001' },
    { paymentMethod: 'crypto' },
    { rentMonth: '2026-13' },
  ])
    await result(await record(payload), 400);
  for (const bookingId of [12, 13, 14, 999]) await result(await record({ bookingId }), 404);
  await result(await record({ rentMonth: '2026-09' }), 400);
  await result(await record({ rentMonth: '2027-04' }), 400);
  await result(await record({ amount: 1 }), 409);
  await result(await request('/record', 'POST', cash, 'tenant', 2), 403);
  await result(await request('/record', 'POST', cash, 'owner', 8), 404);
  assert.equal((await client.query('SELECT count(*) FROM payments')).rows[0].count, '0');
});
test('cash utility payment settles the exact invoice and blocks another tenant upload', async () => {
  const payload = {
    paymentFor: 'utility',
    utilityChargeId: 1,
    amount: '300.00',
    bookingId: 999,
    rentMonth: '2099-12',
  };
  const payment = await result(await record(payload), 201);
  assert.equal(Number(payment.booking_id), 11);
  assert.equal(payment.rent_month.slice(0, 7), '2026-10');
  assert.equal(Number(payment.utility_charge_id), 1);
  const tenant = await result(await request('/utilities', 'GET', undefined, 'tenant', 2), 200);
  assert.equal(tenant[0].payment_status, 'paid');
  assert.equal((await result(await request(), 200)).utilities.length, 0);
  await result(await record(payload), 409);
  await result(
    await request(
      '/utilities/charges/1/receipt',
      'POST',
      { paymentMethod: 'cash', proofImage: proof },
      'tenant',
      2,
    ),
    409,
  );
});
test('utility bills reject wrong owners, changed amounts, and pending receipts', async () => {
  const payload = { ...cash, paymentFor: 'utility', utilityChargeId: 1, amount: '300' };
  await result(await request('/record', 'POST', payload, 'owner', 8), 404);
  await result(await record({ ...payload, amount: 299 }), 409);
  await client.query(
    "INSERT INTO payments(booking_id,utility_charge_id,amount,payment_for,payment_status,submitted_by_role,rent_month) VALUES(11,1,300,'utility','pending','tenant','2026-10-01')",
  );
  await result(await record(payload), 409);
});

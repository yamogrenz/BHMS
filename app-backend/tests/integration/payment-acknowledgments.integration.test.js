process.env.KALIRENT_DATABASE_ADMIN = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const schema = 'kalirent_ack_test_' + randomUUID().replaceAll('-', '');
let server, base;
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
  assert(/^kalirent_ack_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,public_id UUID DEFAULT gen_random_uuid());
    CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT);
    CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
    CREATE TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,booking_reference TEXT,deposit_amount NUMERIC,reservation_fee_cents BIGINT,reservation_credit_cents BIGINT DEFAULT 0,reservation_credit_month DATE);
    CREATE TABLE leases(id BIGINT PRIMARY KEY,booking_id BIGINT,monthly_rate NUMERIC);
    CREATE TABLE room_utility_charges(id BIGINT PRIMARY KEY,electricity_cents BIGINT,water_cents BIGINT);
    CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT,amount NUMERIC,payment_for TEXT,payment_method TEXT,reference_number TEXT,rent_month DATE,utility_charge_id BIGINT,receipt_group_id UUID,payment_status TEXT,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),reviewed_at TIMESTAMPTZ,reviewed_by BIGINT,gateway_livemode BOOLEAN,review_note TEXT);
    CREATE TABLE payment_audit_events(id BIGSERIAL PRIMARY KEY,payment_id BIGINT,action TEXT,to_status TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),note TEXT);
    CREATE TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,UNIQUE(recipient_id,event_key));
    INSERT INTO users VALUES(1,'Tenant Ñame','tenant@example.test'),(2,'Owner Ñame','owner@example.test'),(3,'Other tenant','other@example.test');
    INSERT INTO boarding_houses VALUES(1,2,'Original property'); INSERT INTO rooms VALUES(1,1,'101');
    INSERT INTO bookings VALUES(1,1,1,'BK-ORIGINAL',2000,50000,0,NULL); INSERT INTO leases VALUES(1,1,2000);
    INSERT INTO room_utility_charges VALUES(1,20000,10000);
    INSERT INTO payments(booking_id,amount,payment_for,payment_status,paid_at,payment_method) VALUES(1,700,'rent','paid',NOW()-INTERVAL '1 month','cash'),(1,900,'rent','refunded',NOW()-INTERVAL '1 month','cash'),(1,100,'rent','pending',NULL,'cash');`);
  await query(fs.readFileSync('database/migrations/20261113-payment-acknowledgments.sql', 'utf8'));
  require.cache[require.resolve('../../src/config/database')].exports = { query, connect };
  const app = express();
  app.use('/payments', require('../../src/features/payments/acknowledgments.routes'));
  // Node fetch blocks some ephemeral ports, so retry binding if the OS selects one.
  do {
    if (server) await new Promise((r) => server.close(r));
    server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
  } while ([6000, 6665, 6666, 6667, 6668, 6669, 6697, 10080].includes(server.address().port));
  base = 'http://127.0.0.1:' + server.address().port + '/payments/';
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (/^kalirent_ack_test_[a-f0-9]{32}$/.test(schema))
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await pool.end();
});
async function add(overrides = {}) {
  const p = {
    amount: 500,
    for: 'rent',
    status: 'paid',
    method: 'cash',
    month: '2026-11-01',
    group: null,
    utility: null,
    ...overrides,
  };
  return (
    await query(
      `INSERT INTO payments(booking_id,amount,payment_for,payment_status,payment_method,rent_month,receipt_group_id,utility_charge_id,paid_at,reviewed_at,reviewed_by,gateway_livemode)
    VALUES(1,$1,$2,$3,$4,$5,$6,$7,CASE WHEN $3='paid' THEN NOW() END,CASE WHEN $3='paid' THEN NOW() END,2,$8) RETURNING id`,
      [
        p.amount,
        p.for,
        p.status,
        p.method,
        p.month,
        p.group,
        p.utility,
        p.test === true ? false : null,
      ],
    )
  ).rows[0].id;
}
async function request(id, role = 'tenant', sub = 1, format = '') {
  return fetch(base + id + '/acknowledgment' + format, {
    headers: role
      ? { Authorization: 'Bearer ' + jwt.sign({ role, sub }, process.env.JWT_SECRET) }
      : {},
  });
}
test('migration backfills confirmed and refunded records without notifying tenants or claiming an old balance', async () => {
  const rows = (await query('SELECT * FROM payment_acknowledgments')).rows;
  assert.equal(rows.length, 2);
  assert(rows.every((r) => r.historical));
  const record = await (await request(1)).json();
  assert.equal(record.items[0].remaining, null);
  assert.equal((await query('SELECT * FROM account_notifications')).rowCount, 0);
  assert.equal((await request(2)).status, 200);
  assert.equal((await request(3)).status, 404);
});
test('pending submissions and test payments never issue acknowledgments', async () => {
  const pending = await add({ status: 'pending' }),
    fake = await add({ test: true });
  assert.equal((await request(pending)).status, 404);
  assert.equal((await request(fake)).status, 404);
  await query(
    "UPDATE payments SET payment_status='paid',paid_at=NOW(),reviewed_at=NOW() WHERE id=$1",
    [pending],
  );
  const record = await (await request(pending)).json();
  assert.match(record.number, /^ACK-\d{4}-\d{8,}$/);
  assert.equal(record.amount, '500.00');
  assert.equal(record.historical, false);
  assert.equal(
    (await query('SELECT * FROM account_notifications WHERE record_id=$1', [pending])).rowCount,
    1,
  );
});
test('partial rent captures the actual received amount and balance, not a fully paid bill', async () => {
  const id = await add({ month: '2026-12-01', amount: 600 });
  const record = await (await request(id)).json();
  assert.equal(record.amount, '600.00');
  assert.equal(Number(record.items[0].remaining), 1400);
  await add({ month: '2026-12-01', amount: 1400 });
  const again = await (await request(id)).json();
  assert.equal(Number(again.items[0].remaining), 1400);
  assert.equal(again.number, record.number);
});
test('room, rate and user edits cannot change an issued acknowledgment', async () => {
  const id = await add({ for: 'deposit', month: null, amount: 2000 });
  const original = await (await request(id)).json();
  await query(
    "UPDATE users SET full_name='Changed tenant' WHERE id=1; UPDATE rooms SET room_number='NEW' WHERE id=1; UPDATE boarding_houses SET name='Changed property' WHERE id=1; UPDATE leases SET monthly_rate=9999",
  );
  assert.deepEqual(await (await request(id)).json(), original);
  await assert.rejects(query('UPDATE payments SET amount=1 WHERE id=$1', [id]), /immutable/);
  await assert.rejects(
    query("UPDATE payment_acknowledgment_items SET snapshot='{}' WHERE payment_id=$1", [id]),
    /immutable/,
  );
  await assert.rejects(
    query(
      'DELETE FROM payment_acknowledgments WHERE id=(SELECT acknowledgment_id FROM payment_acknowledgment_items WHERE payment_id=$1)',
      [id],
    ),
    /immutable/,
  );
});
test('combined allocations share a number, include utility breakdown and notify once', async () => {
  const c = await connect(),
    group = randomUUID();
  let first, second;
  try {
    await c.query('BEGIN');
    first = (
      await c.query(
        "INSERT INTO payments(booking_id,amount,payment_for,payment_status,payment_method,receipt_group_id,paid_at) VALUES(1,1000,'rent','paid','gcash',$1,NOW()) RETURNING id",
        [group],
      )
    ).rows[0].id;
    second = (
      await c.query(
        "INSERT INTO payments(booking_id,amount,payment_for,payment_status,payment_method,receipt_group_id,utility_charge_id,paid_at) VALUES(1,300,'utility','paid','gcash',$1,1,NOW()) RETURNING id",
        [group],
      )
    ).rows[0].id;
    await c.query('COMMIT');
  } finally {
    c.release();
  }
  const a = await (await request(first)).json(),
    b = await (await request(second)).json();
  assert.deepEqual(a, b);
  assert.equal(a.amount, '1300.00');
  assert.equal(a.items.length, 2);
  assert.equal(Number(a.items[1].utility.water), 100);
  assert.equal(
    (
      await query('SELECT * FROM account_notifications WHERE record_id=ANY($1::bigint[])', [
        [first, second],
      ])
    ).rowCount,
    1,
  );
});
test('refund updates show alongside the unchanged original snapshot and receipt number', async () => {
  const id = await add({ for: 'reservation', month: null, amount: 500 });
  const before = await (await request(id)).json();
  await query(
    "UPDATE payments SET payment_status='refunded',review_note='Money returned' WHERE id=$1",
    [id],
  );
  await query(
    "INSERT INTO payment_audit_events(payment_id,action,to_status,note) VALUES($1,'status_changed','refunded','Money returned')",
    [id],
  );
  const after = await (await request(id)).json();
  assert.equal(after.number, before.number);
  assert.equal(after.amount, before.amount);
  assert.equal(after.items[0].amount, before.items[0].amount);
  assert.equal(after.status, 'refunded');
  assert.equal(after.items[0].refunds[0].reason, 'Money returned');
  await assert.rejects(
    query("UPDATE payments SET payment_status='pending' WHERE id=$1", [id]),
    /immutable/,
  );
});
test('only the tenant, receiving owner or admin can retrieve or download acknowledgments', async () => {
  const id = await add();
  for (const [role, sub] of [
    ['tenant', 3],
    ['owner', 3],
    ['guest', 1],
  ])
    for (const format of ['', '?format=pdf'])
      assert.equal((await request(id, role, sub, format)).status, 404);
  assert.equal((await request(id, null)).status, 401);
  assert.equal((await request(id, 'owner', 2)).status, 200);
  assert.equal((await request(id, 'admin', 99)).status, 200);
  const pdf = await request(id, 'tenant', 1, '?format=pdf');
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);
  assert.match(pdf.headers.get('cache-control'), /no-store/);
  assert.match(pdf.headers.get('content-disposition'), /ACK-.*\.pdf/);
  const body = Buffer.from(await pdf.arrayBuffer());
  assert.equal(body.subarray(0, 5).toString(), '%PDF-');
  assert(body.length > 2000);
});
test('receipt and notification issuance roll back with a failed payment transaction', async () => {
  const c = await connect();
  let id;
  try {
    await c.query('BEGIN');
    id = (
      await c.query(
        "INSERT INTO payments(booking_id,amount,payment_for,payment_status,payment_method,paid_at) VALUES(1,300,'other','paid','cash',NOW()) RETURNING id",
      )
    ).rows[0].id;
    await c.query('ROLLBACK');
  } finally {
    c.release();
  }
  assert.equal(
    (await query('SELECT * FROM payment_acknowledgment_items WHERE payment_id=$1', [id])).rowCount,
    0,
  );
  assert.equal(
    (await query('SELECT * FROM account_notifications WHERE record_id=$1', [id])).rowCount,
    0,
  );
});

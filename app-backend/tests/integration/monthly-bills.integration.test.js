const { test, before, beforeEach, after, mock } = require('node:test');
const assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto'),
  fs = require('node:fs');
const pool = require('../../src/config/database'),
  express = require('express'),
  jwt = require('jsonwebtoken');
const { manilaToday } = require('../../src/features/payments/rent-reminders');
const billingDate = new Date('2026-11-14T04:00:00Z');
const schema = 'kalirent_monthly_test_' + randomUUID().replaceAll('-', ''),
  month = manilaToday(billingDate).slice(0, 7),
  secret = process.env.JWT_SECRET;
let server, origin, proof;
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
  mock.timers.enable({ apis: ['Date'], now: billingDate });
  assert(/^kalirent_monthly_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT,gcash_account_name TEXT,gcash_number TEXT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
 CREATE TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,status TEXT,booking_reference TEXT);
 CREATE TABLE leases(id BIGINT PRIMARY KEY,tenant_id BIGINT,booking_id BIGINT,monthly_rate NUMERIC(12,2),start_date DATE,end_date DATE,status TEXT,rent_due_timing TEXT,rent_due_date DATE);
 CREATE TABLE room_utility_bills(id BIGINT PRIMARY KEY,room_id BIGINT,billing_month DATE,tenant_count INT);
 CREATE TABLE room_utility_charges(id BIGINT PRIMARY KEY,bill_id BIGINT,booking_id BIGINT,tenant_id BIGINT,electricity_cents BIGINT,water_cents BIGINT);
 CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT,utility_charge_id BIGINT,amount NUMERIC(12,2),payment_for TEXT,payment_method TEXT,reference_number TEXT,payment_status VARCHAR(20),submitted_by_role TEXT,rent_month DATE,proof_image TEXT,gcash_account_name TEXT,gcash_number TEXT,reviewed_by BIGINT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),review_note TEXT,payment_provider TEXT,gateway_livemode BOOLEAN,provider_session_id TEXT,provider_payment_id TEXT);
 CREATE TABLE payment_gateway_attempts(id UUID,payment_id BIGINT,approved_at TIMESTAMPTZ);
 CREATE TABLE payment_audit_events(id BIGINT,payment_id BIGINT,actor_id BIGINT,action TEXT,from_status TEXT,to_status TEXT,note TEXT,created_at TIMESTAMPTZ);
 INSERT INTO users VALUES(2,'Tenant','t@example.test',NULL),(3,'Other','other@example.test',NULL);
 INSERT INTO boarding_houses VALUES(1,7,'House','Owner','09123456789'),(2,8,'Other house','Different owner','09999999999'),(3,7,'Separate account','Owner','09888888888');
 INSERT INTO rooms VALUES(1,1,'106'),(2,1,'101'),(3,2,'201'),(4,3,'301');
 INSERT INTO bookings VALUES(11,2,1,'confirmed','B11'),(12,2,2,'confirmed','B12'),(13,2,3,'confirmed','B13'),(14,3,1,'confirmed','B14'),(15,2,4,'confirmed','B15');
 INSERT INTO leases VALUES(21,2,11,1500,'${month}-01',NULL,'active','start_day',NULL),(22,2,13,2000,'${month}-01',NULL,'active','start_day',NULL),(23,3,14,1000,'${month}-01',NULL,'active','start_day',NULL),(24,2,15,1000,'${month}-01',NULL,'active','start_day',NULL);
 INSERT INTO room_utility_bills VALUES(1,2,'${month}-01',3);
 INSERT INTO room_utility_charges VALUES(51,1,12,2,20000,30000);`);
  const migration = fs.readFileSync(
    require('node:path').join(
      __dirname,
      '../../database/migrations/20261101-combined-payment-receipts.sql',
    ),
    'utf8',
  );
  await query(migration);
  await query(migration);
  await query(
    "CREATE UNIQUE INDEX monthly_test_rent ON payments(booking_id,rent_month) WHERE submitted_by_role='tenant' AND payment_for='rent' AND payment_status IN ('pending','paid'); CREATE UNIQUE INDEX monthly_test_utility ON payments(utility_charge_id) WHERE payment_status IN ('pending','paid')",
  );
  await require('../helpers/receiving-account-fixture')(query);
  require.cache[require.resolve('../../src/config/database')].exports = { query, connect };
  process.env.JWT_SECRET = 'monthly-bills-integration-only';
  proof =
    'data:image/png;base64,' +
    (
      await require('sharp')({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
        .png()
        .toBuffer()
    ).toString('base64');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/payments', require('../../src/features/payments/payments.routes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port + '/payments';
});
beforeEach(async () => {
  await query('TRUNCATE payments RESTART IDENTITY');
});
after(async () => {
  mock.timers.reset();
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  await pool.end();
  if (secret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = secret;
});
async function request(path, body, sub = 2, role = 'tenant', method = body ? 'POST' : 'GET') {
  const res = await fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}
const payload = (extra) => ({
  groupKey: require('../../src/features/payments/receiving-accounts').groupKey({owner_id:7,gcash_account_name:'Owner',gcash_number:'09123456789',preferred_payment_method:'gcash',cash_enabled:true}),
  itemIds: ['rent:11:' + month, 'utility:51'],
  amount: 2000,
  paymentMethod: 'gcash',
  proofImage: proof,
  ...extra,
});
test('a bank-only monthly invoice pays rent and utilities to the same snapshotted bank account',async()=>{
  try{
    await query("UPDATE boarding_houses SET gcash_account_name=NULL,gcash_number=NULL,bank_name='Test Bank',bank_account_name='Test Owner',bank_account_number='001234567890',cash_enabled=false,preferred_payment_method='bank_transfer' WHERE id=1");
    const group=(await request('/monthly-bills')).body.find(g=>g.bank_account_number==='001234567890');
    assert.ok(group);assert.equal(group.total,'2000.00');assert.equal(group.preferred_payment_method,'bank_transfer');
    const result=await request('/monthly-bills/receipt',payload({groupKey:group.key,paymentMethod:'bank_transfer'}));
    assert.equal(result.status,201,JSON.stringify(result.body));
    const rows=(await query('SELECT bank_account_number,gcash_number FROM payments ORDER BY id')).rows;
    assert.equal(rows.length,2);assert.ok(rows.every(row=>row.bank_account_number==='001234567890'&&row.gcash_number===null));
    await query("UPDATE boarding_houses SET bank_account_number='009999999999' WHERE id=1");
    assert.ok((await query('SELECT bank_account_number FROM payments')).rows.every(row=>row.bank_account_number==='001234567890'));
  }finally{
    await query("UPDATE boarding_houses SET gcash_account_name='Owner',gcash_number='09123456789',bank_name=NULL,bank_account_name=NULL,bank_account_number=NULL,cash_enabled=true,preferred_payment_method='gcash' WHERE id=1");
  }
});
test('outstanding summary itemizes rent and utility shares, with separate owners/accounts', async () => {
  const r = await request('/monthly-bills');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.length, 3);
  const group = r.body.find((g) => Number(g.owner_id) === 7 && g.gcash_number === '09123456789');
  assert.equal(group.total, '2000.00');
  assert.deepEqual(
    group.items.map((i) => i.type),
    ['rent', 'utility'],
  );
  assert.equal(Number(group.items[1].electricity_cents), 20000);
  assert(!group.items.some((i) => i.booking_id === 14));
  assert.equal((await request('/monthly-bills', undefined, 7, 'owner')).status, 403);
});
test('ended lease keeps arrears and utility shares payable until verified, with no new rent', async () => {
  try {
    await query(`UPDATE leases SET start_date='2026-10-14',end_date='2026-11-14',status='ended' WHERE id=21;
      UPDATE bookings SET status='completed' WHERE id=11;
      UPDATE room_utility_charges SET booking_id=11 WHERE id=51`);
    const bills = async () => (await request('/monthly-bills')).body
      .flatMap(group => group.items).filter(item => Number(item.booking_id) === 11);
    const open = await bills();
    assert.deepEqual(open.map(item => item.id), ['rent:11:2026-10', 'utility:51']);
    assert.ok(open.every(item => item.ended && item.can_pay));
    assert.equal((await request('/monthly-bills/receipt', payload())).status, 409);
    const body = payload({ itemIds: open.map(item => item.id) });
    assert.equal((await request('/monthly-bills/receipt', body, 3)).status, 409);
    const submitted = await request('/monthly-bills/receipt', body);
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    assert.ok((await bills()).every(item => item.status === 'pending' && !item.can_pay));
    assert.equal((await request('/monthly-bills/receipt', body)).status, 409);
    const review = await request('/' + submitted.body.id, { paymentStatus: 'paid', receiptConfirmed: true }, 7, 'owner', 'PUT');
    assert.equal(review.status, 200);
    assert.deepEqual(await bills(), []);
    assert.equal((await query('SELECT status FROM leases WHERE id=21')).rows[0].status, 'ended');
  } finally {
    await query(`UPDATE leases SET start_date='${month}-01',end_date=NULL,status='active' WHERE id=21;
      UPDATE bookings SET status='confirmed' WHERE id=11;
      UPDATE room_utility_charges SET booking_id=12 WHERE id=51`);
  }
});
test('one receipt creates exact allocations, and owner confirmation atomically pays both', async () => {
  let r = await request('/monthly-bills/receipt', payload());
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.amount, '2000.00');
  assert.equal(r.body.payment_for, 'combined');
  assert.equal(r.body.allocations.length, 2);
  assert.equal(r.body.allocations[0].amount, '1500.00');
  assert.equal(r.body.allocations[1].amount, '500.00');
  assert.equal(
    (await query('SELECT count(*) FROM payments WHERE proof_image IS NOT NULL')).rows[0].count,
    '1',
  );
  const id = r.body.id;
  assert.equal((await request('/' + id, undefined, 3)).status, 404);
  assert.equal(
    (await request('/' + id, { paymentStatus: 'paid', receiptConfirmed: true }, 8, 'owner', 'PUT'))
      .status,
    403,
  );
  assert.equal((await request('/' + id, { paymentStatus: 'paid' }, 7, 'owner', 'PUT')).status, 400);
  r = await request('/' + id, { paymentStatus: 'paid', receiptConfirmed: true }, 7, 'owner', 'PUT');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, '2000.00');
  assert.equal(
    (await query("SELECT count(*) FROM payments WHERE payment_status='paid'")).rows[0].count,
    '2',
  );
  const groups = (await request('/monthly-bills')).body;
  assert(!groups.some((g) => g.items.some((i) => i.id === 'utility:51' || i.booking_id === 11)));
});
test('rejects changed amounts, foreign tenants, mixed receiving accounts and deposits without creating records', async () => {
  for (const body of [
    payload({ amount: 1 }),
    payload({ itemIds: ['rent:11:' + month, 'rent:13:' + month], amount: 3500 }),
    payload({ itemIds: ['rent:11:' + month, 'rent:15:' + month], amount: 2500 }),
    payload({ itemIds: ['rent:14:' + month], amount: 1000 }),
    payload({ itemIds: ['deposit:11'] }),
    payload({ proofImage: 'data:image/png;base64,bad' }),
  ])
    assert([400, 409].includes((await request('/monthly-bills/receipt', body)).status));
  assert.equal((await query('SELECT count(*) FROM payments')).rows[0].count, '0');
});
test('pending receipts block duplicates; decline allows correction; concurrent attempts create one receipt only', async () => {
  const results = await Promise.all([
    request('/monthly-bills/receipt', payload()),
    request('/monthly-bills/receipt', payload()),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const id = results.find((r) => r.status === 201).body.id;
  assert.equal(
    (await request('/' + id, { paymentStatus: 'failed' }, 7, 'owner', 'PUT')).status,
    400,
  );
  assert.equal(
    (
      await request(
        '/' + id,
        { paymentStatus: 'failed', reviewNote: 'Receipt does not match.' },
        7,
        'owner',
        'PUT',
      )
    ).status,
    200,
  );
  assert.equal((await request('/monthly-bills/receipt', payload())).status, 201);
  assert.equal(
    (await query("SELECT count(*) FROM payments WHERE payment_status='pending'")).rows[0].count,
    '2',
  );
});
test('partial historical rent reduces the combined balance without affecting the utility share', async () => {
  await query(
    `INSERT INTO payments(booking_id,amount,payment_for,payment_method,payment_status,rent_month) VALUES(11,500,'rent','cash','paid','${month}-01')`,
  );
  const r = await request('/monthly-bills/receipt', payload({ amount: 1500 }));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.allocations.find((i) => i.payment_for === 'rent').amount, '1000.00');
});
test('refund records preserve the whole receipt and cannot change only one allocation', async () => {
  const submitted = await request('/monthly-bills/receipt', payload()),
    id = submitted.body.id;
  await request('/' + id, { paymentStatus: 'paid', receiptConfirmed: true }, 7, 'owner', 'PUT');
  const r = await request(
    '/' + id + '/refund',
    { confirmRefund: true, reason: 'Returned the entire transfer.' },
    7,
    'owner',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(
    r.body.allocations.every((i) => i.payment_status === 'refunded'),
    true,
  );
  assert.equal(
    (await request('/' + id, { paymentStatus: 'paid', receiptConfirmed: true }, 7, 'owner', 'PUT'))
      .status,
    409,
  );
});
test('a changed receiving account invalidates the reviewed total before any allocation is created', async () => {
  await query("UPDATE boarding_houses SET gcash_number='09777777777' WHERE id=1");
  try {
    assert.equal((await request('/monthly-bills/receipt', payload())).status, 409);
    assert.equal((await query('SELECT count(*) FROM payments')).rows[0].count, '0');
  } finally {
    await query("UPDATE boarding_houses SET gcash_number='09123456789' WHERE id=1");
  }
});
test('a failed allocation rolls back the entire combined receipt', async () => {
  await query(
    "CREATE FUNCTION reject_monthly_utility() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.payment_for='utility' THEN RAISE EXCEPTION 'Simulated allocation failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER fail_monthly_utility BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION reject_monthly_utility()",
  );
  try {
    assert.equal((await request('/monthly-bills/receipt', payload())).status, 500);
    assert.equal((await query('SELECT count(*) FROM payments')).rows[0].count, '0');
  } finally {
    await query(
      'DROP TRIGGER fail_monthly_utility ON payments; DROP FUNCTION reject_monthly_utility()',
    );
  }
});

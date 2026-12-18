const authFixture=require('../helpers/auth-fixture');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  express = require('express'),
  jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
let client, server, origin;
const previousSecret = process.env.JWT_SECRET;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',owner_verification_status TEXT DEFAULT 'approved',created_at TIMESTAMPTZ DEFAULT NOW(),phone_number TEXT,profile_image TEXT,government_id_image TEXT,business_documents JSONB DEFAULT '[]',permit_image TEXT,mobile_verification_status TEXT,onboarding_profile JSONB,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT,status TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),description TEXT,address_line TEXT,barangay TEXT,municipality TEXT,province TEXT,latitude NUMERIC,longitude NUMERIC,rules TEXT,permit_images JSONB,property_images JSONB DEFAULT '[]',gcash_account_name TEXT,gcash_number TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT,monthly_rate NUMERIC,capacity INT,status TEXT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,room_id BIGINT,tenant_id BIGINT,booking_reference TEXT,status TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),move_in_date DATE,move_out_date DATE,monthly_rate NUMERIC,deposit_amount NUMERIC,deposit_months SMALLINT,notes TEXT,number_of_occupants INT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,booking_id BIGINT,tenant_id BIGINT,owner_id BIGINT,room_id BIGINT,status TEXT,start_date DATE,end_date DATE,monthly_rate NUMERIC,rent_due_timing TEXT NOT NULL DEFAULT 'lease_start',rent_due_date DATE);
    CREATE TEMP TABLE visit_requests(id BIGINT PRIMARY KEY,room_id BIGINT,tenant_id BIGINT,status TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE payments(id BIGINT PRIMARY KEY,booking_id BIGINT,amount NUMERIC,payment_status TEXT,payment_for TEXT DEFAULT 'rent',payment_method TEXT DEFAULT 'gcash',submitted_by_role TEXT DEFAULT 'tenant',rent_month DATE,proof_image TEXT,review_note TEXT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,reference_number TEXT,payment_provider TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),gcash_account_name TEXT,gcash_number TEXT,provider_session_id TEXT,provider_payment_id TEXT,gateway_livemode BOOLEAN,receipt_group_id UUID);
    CREATE TEMP TABLE payment_gateway_attempts(id UUID,payment_id BIGINT,approved_at TIMESTAMPTZ);
    CREATE TEMP TABLE maintenance_requests(id BIGINT PRIMARY KEY,tenant_id BIGINT,owner_id BIGINT,room_id BIGINT,status TEXT,version INTEGER DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE maintenance_request_events(id BIGINT PRIMARY KEY);
    CREATE TEMP TABLE images(id BIGINT PRIMARY KEY,owner_id BIGINT,property_id BIGINT,room_id BIGINT,image_type TEXT,original_name TEXT,file_url TEXT);
    INSERT INTO users(id,full_name,email,role) VALUES(1,'Tenant','tenant@test.invalid','tenant'),(7,'Owner','owner@test.invalid','owner'),(8,'Other','other@test.invalid','owner'),(9,'Admin','admin@test.invalid','admin');
    INSERT INTO boarding_houses(id,owner_id,name,status,permit_images,gcash_number) VALUES(1,7,'Private test house','approved','["PRIVATE-PERMIT"]','PRIVATE-GCASH');
    INSERT INTO rooms VALUES(1,1,'101',1500,2,'available');
    INSERT INTO bookings(id,room_id,tenant_id,booking_reference,status) VALUES(1,1,1,'BK-TEST','pending');`);
  for (const name of ['20261030-system-improvements.sql', '20261030-z-payment-audit-actors.sql']) {
    const sql = fs
      .readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8')
      .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS')
      .replaceAll('FUNCTION preserve_payment_history', 'FUNCTION pg_temp.preserve_payment_history')
      .replaceAll('FUNCTION audit_payment_status', 'FUNCTION pg_temp.audit_payment_status');
    await client.query(sql);
    await client.query(sql);
  }
  await client.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261031-room-utility-billing.sql'), 'utf8').replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'));
  await client.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261107-owner-onboarding.sql'), 'utf8').replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'));
  await authFixture.install(client);await authFixture.seed(client);
  const tables = (
    await client.query(
      "SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['users'::regclass,'payments'::regclass,'account_notifications'::regclass,'payment_audit_events'::regclass])",
    )
  ).rows;
  assert(tables.every((row) => row.relpersistence === 't'));
  const database = {
    query: (...args) => client.query(...args),
    connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
  };
  const filename = require.resolve('../../src/config/database');
  require.cache[filename] = { id: filename, filename, loaded: true, exports: database };
  process.env.JWT_SECRET = 'system-improvements-integration-only';
  const app = express();
  app.use(express.json());
  app.use(require('../../src/shared/session-validation').sessionValidation(database));
  app.use('/api/notifications', require('../../src/features/system/notifications.routes').router);
  app.use('/api/dashboard', require('../../src/features/system/dashboard-updates.routes'));
  app.use('/api/payments', require('../../src/features/payments/payments.routes'));
  app.use('/api/users', require('../../src/features/users/users.routes'));
  app.use('/api/system', require('../../src/features/system/system.routes'));
  app.use('/api/boarding-houses', require('../../src/features/properties/boarding-houses.routes'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const token = (role = 'owner', sub = 7, ver = 0) =>
  authFixture.token({role,sub,ver});
async function request(url, role = 'owner', sub = 7, method = 'GET', body) {
  ({route:url,body}=await require('../helpers/public-user-fixture').requestReferences(client,url,body));
  return fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(role ? { Authorization: 'Bearer ' + token(role, sub) } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
test('health check exposes no user information and public property responses exclude private documents/accounts', async () => {
  const health = await (await request('/api/system/test-db', null)).json();
  assert.deepEqual(health, { status: 'ok' });
  for (const endpoint of ['/api/boarding-houses', '/api/boarding-houses/1']) {
    const response = await request(endpoint, null);
    assert.equal(response.status, 200);
    const text = await response.text();
    assert(!text.includes('PRIVATE-'));
    assert(!text.includes('permit_images'));
    assert(!text.includes('gcash_number'));
  }
});
test('notification delivery is idempotent and read state is shared between devices but isolated by recipient', async () => {
  const first = await (await request('/api/notifications')).json();
  assert(first.some((row) => row.target.type === 'booking' && row.target.recordId === 1));
  assert.deepEqual(await (await request('/api/notifications')).json(), first);
  const read = await request('/api/notifications/read', 'owner', 7, 'POST', {
    ids: first.map((row) => row.id),
  });
  assert.equal(read.status, 200);
  assert((await (await request('/api/notifications')).json()).every((row) => row.read));
  assert.deepEqual(await (await request('/api/notifications', 'owner', 8)).json(), []);
  await request('/api/notifications', 'tenant', 1);
  await client.query("UPDATE bookings SET status='confirmed' WHERE id=1");
  const tenant = await (await request('/api/notifications', 'tenant', 1)).json();
  assert(tenant.some((row) => row.target.type === 'booking'));
});
test('a tenant gets one lease end notification across repeated polls and booking completion', async () => {
  const {notifyLeaseEnd} = require('../../src/features/leases/lease-edit-notification');
  const alerts = async () => (await request('/api/notifications', 'tenant', 1)).json();
  await client.query(`INSERT INTO bookings(id,room_id,tenant_id,booking_reference,status)
    VALUES(910,1,1,'BK-910','confirmed');
    INSERT INTO leases(id,booking_id,tenant_id,owner_id,room_id,status,start_date,monthly_rate)
    VALUES(911,910,1,7,1,'active',CURRENT_DATE,0)`);
  try {
    const previousIds = new Set((await alerts()).map(row => row.id));
    await client.query("UPDATE leases SET status='ended',end_date=CURRENT_DATE WHERE id=911; UPDATE bookings SET status='completed' WHERE id=910");
    await notifyLeaseEnd(client, {id:911,tenant_id:1,room_number:'Room 101',boarding_house_name:'Test',
      end_date:'2026-12-17',public_reference:'LSE-911'}, 'Your owner');
    for (const rows of [await alerts(), await alerts()]) {
      const changes = rows.filter(row => !previousIds.has(row.id) && [910,911].includes(row.target.recordId));
      assert.equal(changes.length,1);
      assert.deepEqual(changes[0].target,{type:'lease',recordId:911});
      assert.match(changes[0].message,/Your owner ended your lease for Room 101/);
    }
  } finally {
    await client.query('DELETE FROM leases WHERE id=911; DELETE FROM bookings WHERE id=910');
  }
});
test('lightweight fingerprints change when records change and contain no document content', async () => {
  const before = await (await request('/api/dashboard/revision')).json();
  assert.equal(typeof before.bookings, 'string');
  await client.query("UPDATE bookings SET notes='Changed' WHERE id=1");
  const after = await (await request('/api/dashboard/revision')).json();
  assert.notEqual(before.bookings, after.bookings);
  assert.equal(before.rooms, after.rooms);
  assert(!JSON.stringify(after).includes('PRIVATE-'));
});
test('paged user directory excludes document blobs and account details load them only for admin', async () => {
  await client.query("UPDATE users SET government_id_image='PRIVATE-ID' WHERE id=7");
  const page = await (await request('/api/users?page=1&pageSize=2', 'admin', 9)).json();
  assert.equal(page.records.length, 2);
  assert.equal(page.total, 4);
  assert(!JSON.stringify(page).includes('PRIVATE-ID'));
  const detail = await (await request('/api/users/7', 'admin', 9)).json();
  assert.equal(detail.government_id_image, 'PRIVATE-ID');
  assert.equal((await request('/api/users/7', 'tenant', 1)).status, 403);
});
test('payment reviews record the real actor, preserve approval and require a documented refund', async () => {
  await client.query(
    "INSERT INTO payments(id,booking_id,amount,payment_status,rent_month,proof_image) VALUES(1,1,1500,'pending','2026-10-01','fixture')",
  );
  const approved = await request('/api/payments/1', 'owner', 7, 'PUT', {
    paymentStatus: 'paid',
    receiptConfirmed: true,
  });
  assert.equal(approved.status, 200, await approved.text());
  const events = (await client.query('SELECT * FROM payment_audit_events ORDER BY id')).rows;
  assert.equal(Number(events[0].actor_id), 1);
  assert.equal(Number(events.at(-1).actor_id), 7);
  assert.equal(
    (await request('/api/payments/1', 'owner', 7, 'PUT', { paymentStatus: 'pending' })).status,
    409,
  );
  assert.equal((await request('/api/payments/1', 'owner', 7, 'DELETE')).status, 409);
  await assert.rejects(
    client.query('DELETE FROM payments WHERE id=1'),
    (error) => error.code === '23514',
  );
  assert.equal(
    (
      await request('/api/payments/1/refund', 'owner', 7, 'POST', {
        confirmRefund: true,
        reason: 'Transferred the payment back to the tenant.',
      })
    ).status,
    200,
  );
  const details = await (await request('/api/payments/1')).json();
  assert.equal(details.payment_status, 'refunded');
  assert(details.history.some((row) => row.to_status === 'paid'));
  assert(details.history.some((row) => row.to_status === 'refunded'));
});
test('record APIs expose public profile photos and live revisions detect replacements', async () => {
  await client.query("UPDATE users SET profile_image='/uploads/profile/tenant-test.webp' WHERE id=1");
  await client.query("UPDATE users SET profile_image='/uploads/profile/owner-test.webp' WHERE id=7");
  const payment = await (await request('/api/payments/1')).json();
  assert.equal(payment.tenant_profile_image, '/uploads/profile/tenant-test.webp');
  const properties = await (await request('/api/boarding-houses/manage', 'admin', 9)).json();
  assert.equal(properties.find(property => Number(property.id) === 1).owner_profile_image, '/uploads/profile/owner-test.webp');
  const before = await (await request('/api/dashboard/revision')).json();
  await client.query("UPDATE users SET profile_image='/uploads/profile/tenant-replacement.webp' WHERE id=1");
  const after = await (await request('/api/dashboard/revision')).json();
  assert.notEqual(before.profiles, after.profiles);
});

test('tenant rent and utility bill alerts persist, deduplicate, share read state and retire after submission', async () => {
  const month=(await client.query("SELECT to_char(NOW() AT TIME ZONE 'Asia/Manila','YYYY-MM') AS month")).rows[0].month;
  await client.query(`INSERT INTO leases(id,booking_id,tenant_id,owner_id,room_id,status,start_date,monthly_rate)
    VALUES(101,1,1,7,1,'active',(NOW() AT TIME ZONE 'Asia/Manila')::date,1500);
    INSERT INTO room_utility_bills(room_id,owner_id,billing_month,electricity_cents,water_cents,tenant_count)
    VALUES(1,7,date_trunc('month',NOW() AT TIME ZONE 'Asia/Manila')::date,20000,10000,1);
    INSERT INTO room_utility_charges(bill_id,tenant_id,lease_id,booking_id,electricity_cents,water_cents)
    VALUES(1,1,101,1,20000,10000)`);
  const load=async()=>{const response=await request('/api/notifications','tenant',1);assert.equal(response.status,200,await response.clone().text());return response.json();};
  const first=await load(),billing=first.filter(alert=>['rent_due','utility_bill'].includes(alert.target.type));
  assert.equal(billing.length,2);assert(billing.every(alert=>!alert.read&&alert.tab==='payments'));
  const utility=billing.find(alert=>alert.target.type==='utility_bill');assert(utility.message.includes('₱200.00'));assert(utility.message.includes('₱100.00'));
  assert.deepEqual((await load()).map(alert=>alert.id),first.map(alert=>alert.id));
  await request('/api/notifications/read','tenant',1,'POST',{ids:[utility.id]});
  assert((await load()).find(alert=>alert.id===utility.id).read);
  assert(!(await load()).find(alert=>alert.target.type==='rent_due').read);
  const owner=await(await request('/api/notifications','owner',7)).json();assert(!owner.some(alert=>['utility_bill','rent_due'].includes(alert.target.type)));
  await client.query(`INSERT INTO payments(id,booking_id,amount,payment_for,payment_status,rent_month,utility_charge_id)
    VALUES(900,1,300,'utility','pending',$1::date,1),(901,1,1500,'rent','pending',$1::date,NULL)`,[month+'-01']);
  const after=await load();assert(after.filter(alert=>['rent_due','utility_bill'].includes(alert.target.type)).every(alert=>alert.read));
  assert.equal(after.filter(alert=>alert.target.type==='utility_bill').length,1);
});

test('owner-recorded cash payments notify the tenant without notifying the owner about their own action', async () => {
  await request('/api/notifications','owner',7);
  await request('/api/notifications','tenant',1);
  await client.query(`INSERT INTO payments(id,booking_id,amount,payment_for,payment_method,payment_status,submitted_by_role,rent_month,reviewed_by,paid_at)
    VALUES(902,1,1500,'rent','cash','paid','owner','2026-11-01',7,NOW())`);
  const tenant=await(await request('/api/notifications','tenant',1)).json();
  assert.equal(tenant.filter(alert=>alert.target.type==='payment'&&alert.target.recordId===902).length,1);
  assert(tenant.find(alert=>alert.target.type==='payment'&&alert.target.recordId===902).message.includes('paid'));
  const owner=await(await request('/api/notifications','owner',7)).json();
  assert(!owner.some(alert=>alert.target.type==='payment'&&alert.target.recordId===902));
});

test('an acknowledgment notification suppresses duplicate paid alerts for the same combined receipt', async () => {
  await request('/api/notifications','tenant',1);
  await client.query(`ALTER TABLE pg_temp.payments ADD COLUMN IF NOT EXISTS receipt_group_id UUID;
    INSERT INTO payments(id,booking_id,amount,payment_for,payment_method,payment_status,submitted_by_role,rent_month,reviewed_by,paid_at,receipt_group_id)
      VALUES(910,1,1000,'rent','cash','paid','tenant','2026-12-01',7,NOW(),'18b1c6a1-1234-4b8a-a001-000000000001'),
            (911,1,200,'utility','cash','paid','tenant','2026-12-01',7,NOW(),'18b1c6a1-1234-4b8a-a001-000000000001');
    INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      VALUES(1,'acknowledgment:fixture','payment',911,'Payment acknowledgment is ready.','{"type":"payment","recordId":911}');`);
  for(let attempt=0;attempt<2;attempt++) {
    const alerts=await(await request('/api/notifications','tenant',1)).json();
    const receipt=alerts.filter(alert=>alert.target.type==='payment'&&[910,911].includes(alert.target.recordId));
    assert.equal(receipt.length,1);assert(receipt[0].message.includes('acknowledgment'));
  }
});

test('disabled accounts and revoked session versions lose access on the next request', async () => {
  await client.query('UPDATE users SET is_active=FALSE WHERE id=8');
  assert.equal((await request('/api/notifications', 'owner', 8)).status, 401);
  await client.query('UPDATE users SET session_version=session_version+1 WHERE id=1');
  assert.equal((await request('/api/notifications', 'tenant', 1)).status, 401);
});

test('owner verification decisions revoke old sessions even after later reapproval', async () => {
  for (const [expectedStatus, verificationStatus] of [
    ['approved', 'rejected'],
    ['rejected', 'approved'],
  ]) {
    const response = await request('/api/users/owner-verifications', 'admin', 9, 'POST', {
      owners: [{ id: 7, expectedStatus }],
      verificationStatus,
    });
    assert.equal(response.status, 200, await response.text());
    assert.equal((await request('/api/notifications', 'owner', 7)).status, 401);
  }
  assert.equal(
    (await client.query('SELECT session_version FROM users WHERE id=7')).rows[0].session_version,
    2,
  );
  const freshToken=await authFixture.session(client,(await client.query('SELECT * FROM users WHERE id=7')).rows[0]);
  const response = await fetch(origin + '/api/notifications', {
    headers: { Authorization: 'Bearer ' + freshToken },
  });
  assert.equal(response.status, 200);
});

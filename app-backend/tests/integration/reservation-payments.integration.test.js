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
const previousMailKey = process.env.AUTH_DATA_KEY;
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
  process.env.AUTH_DATA_KEY = 'a9'.repeat(32);
  assert(/^kalirent_reservation_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,profile_image TEXT,phone_number TEXT,is_active BOOLEAN DEFAULT TRUE,public_id UUID DEFAULT gen_random_uuid());
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT,status TEXT,gcash_account_name TEXT,gcash_number TEXT,rules TEXT,address_line TEXT,barangay TEXT,municipality TEXT,province TEXT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT,status TEXT,capacity INTEGER,monthly_rate NUMERIC,security_deposit NUMERIC,deposit_months SMALLINT DEFAULT 0,description TEXT,gender_preference TEXT,is_furnished BOOLEAN);
 CREATE TABLE bookings(id BIGSERIAL PRIMARY KEY,booking_reference TEXT UNIQUE,room_id BIGINT REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),move_in_date DATE,move_out_date DATE,number_of_occupants INT DEFAULT 1,length_of_stay_months INT,primary_purpose TEXT,house_rules_accepted BOOLEAN,monthly_rate NUMERIC,deposit_amount NUMERIC,deposit_months SMALLINT DEFAULT 0,notes TEXT,status TEXT DEFAULT 'pending',created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE leases(id BIGSERIAL PRIMARY KEY,booking_id BIGINT UNIQUE REFERENCES bookings(id),tenant_id BIGINT REFERENCES users(id),owner_id BIGINT REFERENCES users(id),room_id BIGINT REFERENCES rooms(id),start_date DATE,end_date DATE,monthly_rate NUMERIC,status TEXT DEFAULT 'active',rent_due_timing TEXT DEFAULT 'lease_start',rent_due_date DATE);
 CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id),amount NUMERIC,payment_for TEXT,payment_method TEXT,reference_number TEXT,payment_status TEXT,submitted_by_role TEXT,proof_image TEXT,review_note TEXT,reviewed_by BIGINT,reviewed_at TIMESTAMPTZ,paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),gcash_account_name TEXT,gcash_number TEXT,rent_month DATE,gateway_livemode BOOLEAN,payment_provider TEXT,receipt_group_id UUID);
 CREATE TABLE property_team_events(id BIGSERIAL PRIMARY KEY,property_id BIGINT,actor_id BIGINT,action TEXT,record_reference TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE images(id BIGSERIAL PRIMARY KEY,room_id BIGINT,image_type TEXT,file_url TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,UNIQUE(recipient_id,event_key));
 CREATE TABLE auth_mail_outbox(id UUID PRIMARY KEY,kind VARCHAR(30) NOT NULL,payload TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),delivered_at TIMESTAMPTZ);`);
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
  await query('ALTER TABLE payments ADD COLUMN utility_charge_id BIGINT; CREATE TABLE room_utility_charges(id BIGINT PRIMARY KEY,electricity_cents BIGINT,water_cents BIGINT);');
  for(const name of ['20261113-payment-acknowledgments.sql','20261115-transient-stays.sql','20261115-transient-tenant-schedule.sql','20261115-owner-property-deactivation.sql','20261116-transient-payment-windows.sql','20261116-tenant-booking-archive.sql','20261118-booking-decline-reason.sql'])await query(fs.readFileSync(path.join(__dirname,'../../database/migrations',name),'utf8'));
  await query("ALTER TABLE users ADD COLUMN session_version INTEGER DEFAULT 0, ADD COLUMN account_status TEXT DEFAULT 'active';");
  for(const name of ['20261109-auth-security.sql','20261120-login-passkeys.sql'])await query(fs.readFileSync(path.join(__dirname,'../../database/migrations',name),'utf8'));
  await query(fs.readFileSync(path.join(__dirname,'../../database/migrations/20261120-room-visibility.sql'),'utf8'));
  await query(fs.readFileSync(path.join(__dirname,'../../database/migrations/20261219-monthly-room-rental.sql'),'utf8'));
  await query(fs.readFileSync(path.join(__dirname,'../../database/migrations/20261219-reservation-rent-schedule.sql'),'utf8'));
  await require('../helpers/receiving-account-fixture')(query);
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
    'TRUNCATE auth_mail_outbox,account_notifications,support_messages,support_reads,support_tickets,reservation_audit_events,images,payments,leases,bookings,rooms,boarding_houses,users RESTART IDENTITY CASCADE',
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
  if (previousMailKey === undefined) delete process.env.AUTH_DATA_KEY;
  else process.env.AUTH_DATA_KEY = previousMailKey;
});
async function request(method, url, body, sub = 7, role = 'owner') {
  const sid=require('../helpers/auth-fixture').sid || ('00000000-0000-4000-8000-'+String(sub).padStart(12,'0'));
  if(url.startsWith('/payments/settings/')&&method==='PUT'){
    await query("INSERT INTO auth_sessions(id,user_id,refresh_hash,version,origin,expires_at) VALUES($1,$2,$3,0,'http://localhost:4200',NOW()+INTERVAL '8 hours') ON CONFLICT DO NOTHING",[sid,sub,'fixture-'+sub]);
    const user=(await query('SELECT * FROM users WHERE id=$1',[sub])).rows[0];
    const grant=await require('../../src/features/auth/security-proofs').create({query},{sessionOrigin:'http://localhost:4200'},'grant',{},user,'receiving:'+url.split('/').at(-1),sid);
    body={...body,grant};
  }
  const response = await fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1',
      Authorization: 'Bearer ' + jwt.sign({ sub, role, sid, ver:0 }, process.env.JWT_SECRET),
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
const bankReceiving={accountName:'',accountNumber:'',bankName:'Test Bank',bankAccountName:'Test Owner',bankAccountNumber:'001234567890',cashEnabled:false,preferredMethod:'bank_transfer'};
test('receiving accounts are owner-scoped, bank-only is supported, and partial settings never overwrite a valid account',async()=>{
  assert.equal((await request('GET','/payments/settings',null,1,'tenant')).status,403);
  assert.equal((await request('PUT','/payments/settings/1',bankReceiving,8,'owner')).status,404);
  const saved=await request('PUT','/payments/settings/1',bankReceiving);assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.equal(saved.body.bank_account_number,'001234567890');assert.equal(saved.body.gcash_number,null);
  assert.equal((await request('PUT','/payments/settings/1',{...bankReceiving,bankName:''})).status,400);
  assert.equal((await query('SELECT bank_name FROM boarding_houses WHERE id=1')).rows[0].bank_name,'Test Bank');
});
test('bank reservation instructions and payment history remain frozen after owner changes receiving details',async()=>{
  assert.equal((await request('PUT','/payments/settings/1',bankReceiving)).status,200);
  const b=await pending();assert.equal((await accept(b.id)).status,200);
  assert.equal((await request('PUT','/payments/settings/1',{...bankReceiving,bankAccountNumber:'009999999999'})).status,200);
  const details=await request('GET',`/bookings/${b.id}/reservation`,null,1,'tenant');
  assert.equal(details.body.reservation_receiving_accounts.bank_account_number,'001234567890');
  const result=await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'bank_transfer',proofImage:proof},1,'tenant');
  assert.equal(result.status,200,JSON.stringify(result.body));
  const payment=(await query('SELECT bank_name,bank_account_number,gcash_number FROM payments WHERE booking_id=$1',[b.id])).rows[0];
  assert.equal(payment.bank_name,'Test Bank');assert.equal(payment.bank_account_number,'001234567890');assert.equal(payment.gcash_number,null);
});
test('a forged unavailable method rolls back the receipt and keeps the reservation payable',async()=>{
  await request('PUT','/payments/settings/1',bankReceiving);const b=await pending();await accept(b.id);
  const result=await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'gcash',proofImage:proof},1,'tenant');
  assert.equal(result.status,409,JSON.stringify(result.body));assert.match(result.body.message,/unavailable/);
  assert.equal((await query('SELECT id FROM payments WHERE booking_id=$1',[b.id])).rowCount,0);
  assert.equal((await query('SELECT status FROM bookings WHERE id=$1',[b.id])).rows[0].status,'awaiting_payment');
});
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

const cancellationQuote=async(id,sub=1,role='tenant')=>request('GET',`/bookings/${id}/reservation/cancellation`,null,sub,role);
const quotedCancel=(id,quote,sub=1,role='tenant')=>request('POST',`/bookings/${id}/reservation/cancel`,{confirmAction:true,note:'My plans have changed.',cancellationQuote:quote.quote_token},sub,role);
test('unpaid cancellation preview is scoped, releases a hold immediately and preserves competing requests',async()=>{
 const b=await pending(),other=await pending(2);await accept(b.id);
 assert.equal((await cancellationQuote(b.id,2)).status,404);
 const q=await cancellationQuote(b.id);assert.equal(q.status,200,JSON.stringify(q.body));assert.equal(q.body.allowed,true);assert.equal(q.body.payment_status,'unpaid');assert.equal(q.body.refund_cents,0);
 assert.equal((await quotedCancel(b.id,q.body)).status,200);
 assert.equal((await state(b.id)).status,'cancelled');assert.equal((await state(other.id)).status,'pending');
 assert.equal((await accept(other.id)).status,200,'The released spot is immediately available');
 assert.equal((await query('SELECT id FROM payments')).rowCount,0);
 assert.ok((await query("SELECT * FROM account_notifications WHERE recipient_id=7 AND message LIKE 'Tenant cancelled%' ")).rowCount>0);
});
test('cancellation summary must be reviewed again if a payment arrives before confirmation',async()=>{
 const b=await held(),q=(await cancellationQuote(b.id)).body;
 await record(b.id);
 const stale=await quotedCancel(b.id,q);assert.equal(stale.status,409,JSON.stringify(stale.body));assert.match(stale.body.message,/changed/);assert.equal((await state(b.id)).status,'confirmed');
 const fresh=(await cancellationQuote(b.id)).body;assert.equal(fresh.refund_cents,50000);assert.equal((await quotedCancel(b.id,fresh)).status,200);
 assert.equal((await state(b.id)).reservation_state,'refund_required');assert.equal((await query('SELECT payment_status FROM payments')).rows[0].payment_status,'paid','Cancellation must never mark funds refunded');
});
test('cancelling under review keeps funds unresolved and payment history intact',async()=>{
 const b=await held();await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'cash',proofImage:proof},1,'tenant');
 const q=(await cancellationQuote(b.id)).body;assert.equal(q.has_pending_payment,true);assert.equal(q.paid_cents,0);assert.equal((await quotedCancel(b.id,q)).status,200);
 assert.equal((await state(b.id)).reservation_state,'refund_review');assert.equal((await query('SELECT payment_status FROM payments')).rows[0].payment_status,'pending');
});
for(const transient of [false,true])test((transient?'transient':'monthly')+' earlier payment proof after cancellation never revives availability',async()=>{
 if(transient)await transientRoom();const b=transient?await newStay():await pending();await accept(b.id);
 const q=(await cancellationQuote(b.id)).body;assert.equal((await quotedCancel(b.id,q)).status,200);
 const receipt=await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:transient?1000:500,paymentMethod:'cash',proofImage:proof},1,'tenant');assert.equal(receipt.status,200,JSON.stringify(receipt.body));
 assert.equal((await state(b.id)).status,'cancelled');assert.equal((await state(b.id)).reservation_state,'refund_review');
 assert.equal((await request('POST',`/bookings/${b.id}/reservation/review`,{action:'approve',confirmAction:true,receivedConfirmed:true})).status,200);
 assert.equal((await state(b.id)).status,'cancelled');assert.equal((await state(b.id)).reservation_state,'refund_required');
 assert.equal((await query('SELECT id FROM leases')).rowCount,0);
});

test('transient cancellation quote separates the retained deposit from refunded balance',async()=>{
 await transientRoom('non_refundable');const b=await newStay();await accept(b.id);await deposit(b.id);
 await request('POST',`/bookings/${b.id}/transient/balance/record`,balanceBody);
 const q=(await cancellationQuote(b.id)).body;assert.equal(q.paid_cents,300000);assert.equal(q.retained_cents,100000);assert.equal(q.refund_cents,200000);
 const result=await quotedCancel(b.id,q);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(Number((await state(b.id)).transient_refund_cents),q.refund_cents);
 assert.equal((await query("SELECT id FROM payments WHERE payment_status='refunded'")).rowCount,0);
});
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

async function queuedReservationMail() {
  return (await query("SELECT * FROM auth_mail_outbox WHERE kind='booking-payment' ORDER BY created_at")).rows;
}
for (const mode of ['monthly', 'transient', 'owner-bulk', 'admin']) {
  test(`${mode} acceptance queues exactly one payment email with the frozen deadline`, async () => {
    if (mode === 'transient') await transientRoom();
    await query('UPDATE rooms SET reservation_hold_hours=6 WHERE id=1');
    const booking = mode === 'transient' ? await newStay() : await pending();
    assert.equal((await queuedReservationMail()).length, 0, 'Pending requests do not request money');
    const result = mode === 'owner-bulk'
      ? await request('POST', '/bookings/owner-reviews', { confirmAction: true, status: 'confirmed', bookings: [{ id: booking.id, expectedStatus: 'pending' }] })
      : mode === 'admin' ? await request('PUT', '/bookings/' + booking.id, { status: 'confirmed' }, 9, 'admin')
        : await accept(booking.id);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const saved = await state(booking.id), jobs = await queuedReservationMail();
    assert.equal(saved.status, 'awaiting_payment'); assert.equal(jobs.length, 1);
    const payload = JSON.parse(require('../../src/shared/secret-box').open(jobs[0].payload, 'auth-mail:' + jobs[0].id));
    assert.equal(Number(payload.bookingId), Number(booking.id));
    assert.equal(payload.deadline, new Date(saved.reservation_expires_at).toISOString());
    assert.equal(jobs[0].expires_at.toISOString(), payload.deadline);
    assert.equal(saved.reservation_hold_hours, 6);
    assert.equal((await accept(booking.id)).status, 409);
    assert.equal((await queuedReservationMail()).length, 1, 'Duplicate approval cannot queue another email');
  });
}

test('provider failure retries the same email without undoing the accepted booking', async () => {
  const booking = await held(), networkFetch = global.fetch;
  const variables = ['APP_PUBLIC_URL', 'RESEND_API_KEY', 'INVITATION_EMAIL_FROM', 'NODE_ENV'];
  const previous = Object.fromEntries(variables.map(key => [key, process.env[key]]));
  const sent = [];
  Object.assign(process.env, { APP_PUBLIC_URL: 'https://kalirent.example', RESEND_API_KEY: 'test-only', INVITATION_EMAIL_FROM: 'alerts@example.test', NODE_ENV: 'test' });
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    sent.push({ key: options.headers['Idempotency-Key'], body: JSON.parse(options.body) });
    return { ok: sent.length > 1 };
  };
  try {
    const worker = require('../../src/features/auth/auth-mail');
    assert.equal(await worker.deliver({ connect }), true);
    let job = (await queuedReservationMail())[0];
    assert.equal(job.attempts, 1); assert.equal(job.delivered_at, null);
    assert.equal((await state(booking.id)).status, 'awaiting_payment');
    await query("UPDATE auth_mail_outbox SET available_at=NOW()-INTERVAL '1 second'");
    assert.equal(await worker.deliver({ connect }), true);
    job = (await queuedReservationMail())[0];
    assert.equal(job.attempts, 2); assert(job.delivered_at); assert.equal(job.payload, '');
    assert.equal(sent.length, 2); assert.equal(sent[0].key, sent[1].key);
    assert.deepEqual(sent[1].body.to, ['one@example.test']);
    assert.match(sent[1].body.text, /PHP\s*500\.00/);
    assert.match(sent[1].body.text, /Philippine time/);
    assert.equal(await worker.deliver({ connect }), false, 'Successful email is not sent again');
  } finally {
    global.fetch = networkFetch;
    for (const key of variables) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  }
});

for (const change of ["status='cancelled'", "status='payment_review',reservation_state='under_review'", "status='confirmed',reservation_state='paid'", "reservation_expires_at=NOW()-INTERVAL '1 minute'", "reservation_expires_at=reservation_expires_at+INTERVAL '1 hour'"]) {
  test(`queued acceptance email is skipped after ${change}`, async () => {
    const booking = await held();
    const job = (await queuedReservationMail())[0];
    await query(`UPDATE bookings SET ${change} WHERE id=$1`, [booking.id]);
    const networkFetch = global.fetch; let sends = 0;
    global.fetch = async () => { sends++; throw Error('must not send'); };
    try {
      assert.equal(await require('../../src/features/auth/auth-mail').deliver({ connect }), true);
      assert.equal(sends, 0);
      assert((await query('SELECT delivered_at FROM auth_mail_outbox WHERE id=$1', [job.id])).rows[0].delivered_at);
    } finally { global.fetch = networkFetch; }
  });
}

test('declined or fee-free accepted bookings do not queue payment request emails', async () => {
  const declined = await pending();
  assert.equal((await request('PUT', '/bookings/' + declined.id, { status: 'rejected', declineReason: 'Room unavailable' })).status, 200);
  await query('UPDATE rooms SET reservation_fee_cents=0 WHERE id=1');
  const free = await pending(2);
  assert.equal((await accept(free.id)).status, 200);
  assert.equal((await state(free.id)).status, 'confirmed');
  assert.equal((await queuedReservationMail()).length, 0);
});

test('an acceptance rollback never leaves a queued email or a room hold', async () => {
  const booking = await pending(), previous = process.env.AUTH_DATA_KEY;
  process.env.AUTH_DATA_KEY = 'invalid-test-key';
  try { assert.equal((await accept(booking.id)).status, 500); }
  finally { process.env.AUTH_DATA_KEY = previous; }
  assert.equal((await state(booking.id)).status, 'pending');
  assert.equal((await queuedReservationMail()).length, 0);
  assert.equal((await query("SELECT id FROM reservation_audit_events WHERE booking_id=$1 AND action='accepted'", [booking.id])).rowCount, 0);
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

test('payment verification uses the approved due date for both the lease and reservation credit', async () => {
  const booking = await pending();
  const approval = await request('PUT','/bookings/'+booking.id,{
    status:'confirmed',rentDueTiming:'custom',rentDueDate:'2100-01-12',
  });
  assert.equal(approval.status,200,JSON.stringify(approval.body));
  assert.equal(approval.body.rent_due_date,'2100-01-12');
  assert.equal((await record(booking.id)).status,200);
  const result = await query(`SELECT l.rent_due_timing,to_char(l.rent_due_date,'YYYY-MM-DD') AS due,
    to_char(b.reservation_credit_month,'YYYY-MM') AS credit FROM leases l JOIN bookings b ON b.id=l.booking_id
    WHERE b.id=$1`,[booking.id]);
  assert.deepEqual(result.rows,[{rent_due_timing:'custom',due:'2100-01-12',credit:'2100-01'}]);
  const hold = await query('SELECT lease_due_timing,lease_due_date FROM bookings WHERE id=$1',[booking.id]);
  assert.deepEqual(hold.rows,[{lease_due_timing:null,lease_due_date:null}]);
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

async function transientRoom(policy='refundable'){
 await query("UPDATE rooms SET room_type='transient',capacity=4,monthly_rate=0,nightly_rate_cents=100000,reservation_fee_cents=100000,reservation_hold_hours=2,reservation_refund_policy=$1 WHERE id=1",[policy]);
}
async function stayRequest(tenant=1,extra={}){
 const r=(await query('SELECT * FROM rooms WHERE id=1')).rows[0];
 return request('POST','/bookings',{roomId:1,moveInDate:'2099-12-01',arrivalTime:'14:00',stayDays:3,numberOfOccupants:2,houseRulesAccepted:true,reservationAccepted:true,nightlyRateCents:Number(r.nightly_rate_cents),reservationQuote:{feeCents:Number(r.nightly_rate_cents),policy:r.reservation_refund_policy,note:r.reservation_policy_note,holdHours:r.reservation_hold_hours},...extra},tenant,'tenant');
}
async function newStay(extra={}){const r=await stayRequest(1,extra);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
async function deposit(id){const r=await request('POST','/bookings/'+id+'/reservation/record',{confirmAction:true,receivedConfirmed:true,amount:1000,paymentMethod:'cash'});assert.equal(r.status,200,JSON.stringify(r.body));}
async function staySummary(id,sub=1,role='tenant'){const r=await request('GET','/bookings/'+id+'/transient',null,sub,role);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const balanceBody={confirmAction:true,receivedConfirmed:true,amount:2000,paymentMethod:'cash'};
test('transient request snapshots nightly whole-room price, dates and guests without a monthly lease',async()=>{
 await transientRoom();const b=await newStay();assert.equal(b.stay_type,'transient');assert.equal(b.stay_nights,3);assert.equal(Number(b.stay_total_cents),300000);assert.equal(Number(b.reservation_fee_cents),100000);assert.equal(Number(b.monthly_rate),0);assert.equal(b.number_of_occupants,2);assert.equal(b.length_of_stay_months,null);assert.equal((await query('SELECT * FROM leases')).rowCount,0);
 for(const extra of [{moveOutDate:'2099-12-01'},{moveOutDate:'2099-02-30'},{numberOfOccupants:5},{nightlyRateCents:1},{houseRulesAccepted:false}])assert.ok([400,409].includes((await stayRequest(2,extra)).status));
 assert.equal((await query('SELECT * FROM bookings')).rowCount,1);
});
test('transient concurrent acceptance holds whole room, preserves other pending requests, allows adjacent stays',async()=>{
 await transientRoom();const a=await newStay(),b=(await stayRequest(2)).body;const results=await Promise.all([accept(a.id),accept(b.id)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.deepEqual((await query('SELECT status FROM bookings ORDER BY status')).rows.map(r=>r.status),['awaiting_payment','pending']);
 const next=await newStay({moveInDate:'2099-12-04',arrivalTime:'14:00',stayDays:1});assert.equal((await accept(next.id)).status,200);
});
test('transient deposit confirms stay, credits total and issues immutable acknowledgment with actual confirmer',async()=>{
 await transientRoom();const b=await newStay();assert.equal((await accept(b.id)).status,200);await deposit(b.id);const s=await staySummary(b.id);assert.equal(s.status,'confirmed');assert.equal(s.paid_cents,100000);assert.equal(s.balance_cents,200000);assert.equal(s.reservation_credit_month,null);assert.equal((await query('SELECT * FROM leases')).rowCount,0);
 const ack=(await query('SELECT a.party_snapshot,i.snapshot FROM payment_acknowledgments a JOIN payment_acknowledgment_items i ON i.acknowledgment_id=a.id')).rows[0];assert.equal(Number(ack.snapshot.billed),3000);assert.equal(Number(ack.snapshot.remaining),2000);assert.match(ack.snapshot.period,/2099-12-01 14:00 to 2099-12-04 14:00/);assert.equal(ack.party_snapshot.confirmedBy,'Owner');
 assert.ok((await query("SELECT message FROM account_notifications WHERE message LIKE '%first rent%'")).rowCount===0);
 assert.equal((await record(b.id)).status,409);
});
test('balance proof needs owner verification, exact amount and scoped access; generic review/refund cannot bypass',async()=>{
 await transientRoom();const b=await newStay();await accept(b.id);await deposit(b.id);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/receipt',{amount:1999,paymentMethod:'gcash',proofImage:proof},1,'tenant')).status,409);
 const r=await request('POST','/bookings/'+b.id+'/transient/balance/receipt',{amount:2000,paymentMethod:'gcash',proofImage:proof},1,'tenant');assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await staySummary(b.id)).balance_cents,200000);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/review',{action:'approve',confirmAction:true,receivedConfirmed:true},1,'tenant')).status,403);
 assert.equal((await request('GET','/bookings/'+b.id+'/transient',null,2,'tenant')).status,404);
 assert.equal((await request('GET','/bookings/'+b.id+'/transient',null,8,'owner')).status,404);
 const payment=r.body.paymentId;assert.equal((await request('PUT','/payments/'+payment,{paymentStatus:'paid'})).status,409);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/review',{action:'approve',confirmAction:true,receivedConfirmed:true})).status,200);
 assert.equal((await staySummary(b.id)).balance_cents,0);
 assert.equal((await request('POST','/payments/'+payment+'/refund',{confirmRefund:true,reason:'External refund bypass'})).status,409);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/record',balanceBody)).status,409);
});
test('fully paid transient stay checks in on its dates, checks out, creates no recurring lease',async()=>{
 await transientRoom();const today=require('../../src/features/payments/rent-reminders').manilaToday(),end=new Date(Date.parse(today)+3*86400000).toISOString().slice(0,10);const b=await newStay({moveInDate:today,stayDays:3,arrivalTime:'23:59'});await accept(b.id);await deposit(b.id);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/check-in',{confirmAction:true})).status,409);
 const r=await request('POST','/bookings/'+b.id+'/transient/balance/record',balanceBody);assert.equal(r.status,200,JSON.stringify(r.body));
 const doc=(await query("SELECT a.party_snapshot,i.snapshot FROM payment_acknowledgments a JOIN payment_acknowledgment_items i ON i.acknowledgment_id=a.id JOIN payments p ON p.id=i.payment_id WHERE p.payment_for='transient_balance'")).rows[0];assert.equal(doc.party_snapshot.confirmedBy,'Owner');assert.equal(Number(doc.snapshot.remaining),0);
 await query("UPDATE bookings SET check_in_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time,check_out_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time WHERE id=$1",[b.id]);assert.equal((await request('POST','/bookings/'+b.id+'/transient/check-in',{confirmAction:true})).status,200);assert.equal((await state(b.id)).status,'checked_in');
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/cancel',{confirmAction:true,note:'Too late now'})).status,409);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/check-out',{confirmAction:true})).status,200);assert.equal((await state(b.id)).status,'completed');assert.equal((await query('SELECT * FROM leases')).rowCount,0);
 await assert.rejects(query("INSERT INTO leases(booking_id,room_id) VALUES($1,1)",[b.id]),/Transient stays cannot create monthly leases/);
});
test('one-night stay has no extra balance; future check-in and repeated payment are blocked',async()=>{
 await transientRoom();const b=await newStay({stayDays:1});await accept(b.id);await deposit(b.id);assert.equal((await staySummary(b.id)).balance_cents,0);assert.equal((await request('POST','/bookings/'+b.id+'/transient/check-in',{confirmAction:true})).status,409);assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/record',balanceBody)).status,409);
});
test('expired transient hold releases dates and late verified funds require full refund without revival',async()=>{
 await transientRoom();const b=await newStay();await accept(b.id);await query("UPDATE bookings SET reservation_expires_at=NOW()-INTERVAL '1 second' WHERE id=$1",[b.id]);assert.equal((await staySummary(b.id)).status,'expired');
 const other=await newStay();assert.equal((await accept(other.id)).status,200);await deposit(b.id);const s=await staySummary(b.id);assert.equal(s.status,'expired');assert.equal(s.refund_due_cents,100000);assert.equal(s.balance_cents,0);assert.equal((await query('SELECT * FROM leases')).rowCount,0);
});
for(const manager of [true,false])test('transient cancellation reconciles '+(manager?'owner full refund':'tenant non-refundable deposit only')+' and retains receipts',async()=>{
 await transientRoom('non_refundable');const b=await newStay();await accept(b.id);await deposit(b.id);assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/record',balanceBody)).status,200);
 const cancelled=await request('POST','/bookings/'+b.id+'/transient/cancel',{confirmAction:true,note:'Change of travel plans'},manager?7:1,manager?'owner':'tenant');assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));let s=await staySummary(b.id);assert.equal(s.refund_due_cents,manager?300000:200000);assert.equal(s.balance_cents,0);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/refund',{confirmAction:true,refundedConfirmed:false,note:'Returned outside system',referenceNumber:'REF-123'})).status,400);
 const refunded=await request('POST','/bookings/'+b.id+'/transient/refund',{confirmAction:true,refundedConfirmed:true,note:'Returned outside system',referenceNumber:'REF-123'});assert.equal(refunded.status,200,JSON.stringify(refunded.body));s=await staySummary(b.id);assert.equal(s.refund_due_cents,0);assert.equal(s.reservation_state,manager?'refunded':'forfeited');assert.equal((await query('SELECT * FROM payment_acknowledgment_items')).rowCount,2);
});
test('balance verified after cancellation adds full refund requirement and cannot revive booking',async()=>{
 await transientRoom();const b=await newStay();await accept(b.id);await deposit(b.id);await request('POST','/bookings/'+b.id+'/transient/balance/receipt',{amount:2000,paymentMethod:'gcash',proofImage:proof},1,'tenant');await request('POST','/bookings/'+b.id+'/transient/cancel',{confirmAction:true,note:'Owner cannot host this stay'});assert.equal((await request('POST','/bookings/'+b.id+'/transient/balance/review',{action:'approve',confirmAction:true,receivedConfirmed:true})).status,200);const s=await staySummary(b.id);assert.equal(s.status,'cancelled');assert.equal(s.refund_due_cents,300000);
});
test('later room edits never change accepted stay price, terms or dates; invalid changes fail',async()=>{
 await transientRoom();const b=await newStay();const r=await request('PUT','/rooms/1',{roomType:'transient',nightlyRate:2500,capacity:4,reservationRefundPolicy:'non_refundable',checkInTime:'15:00',checkOutTime:'11:00'});assert.equal(r.status,200,JSON.stringify(r.body));await accept(b.id);await deposit(b.id);const s=await staySummary(b.id);assert.equal(Number(s.stay_total_cents),300000);assert.equal(s.reservation_refund_policy,'refundable');assert.equal(s.check_in_time,'14:00:00');assert.equal((await request('PUT','/rooms/1',{roomType:'transient',nightlyRate:2500,capacity:1})).status,409);assert.equal((await request('PUT','/rooms/1',{roomType:'transient',nightlyRate:0})).status,400);assert.equal((await request('PUT','/rooms/1',{roomType:'transient',nightlyRate:100},8,'owner')).status,403);
});
test('closed or maintenance property cannot accept transient request',async()=>{
 await transientRoom();const b=await newStay();await query("UPDATE rooms SET status='maintenance' WHERE id=1");assert.equal((await accept(b.id)).status,409);assert.equal((await state(b.id)).status,'pending');
});
test('owner creates a transient listing with explicit nightly terms, and public date quote uses that rate',async()=>{
 await query("CREATE SEQUENCE rooms_transient_fixture_seq START 2; ALTER TABLE rooms ALTER COLUMN id SET DEFAULT nextval('rooms_transient_fixture_seq')");
 const body={boardingHouseId:1,roomNumber:'T2',roomType:'transient',nightlyRate:1250.25,capacity:3,checkInTime:'15:00',checkOutTime:'11:00',reservationRefundPolicy:'non_refundable'};
 assert.equal((await request('POST','/rooms',{...body,nightlyRate:undefined,monthlyRate:1500})).status,400);
 const r=await request('POST','/rooms',body);assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(Number(r.body.monthly_rate),0);assert.equal(Number(r.body.nightly_rate_cents),125025);assert.equal(Number(r.body.reservation_fee_cents),125025);assert.equal(r.body.reservation_hold_hours,4);assert.equal(r.body.deposit_months,0);
 assert.equal(r.body.is_public,false);
 await query("INSERT INTO images(room_id,image_type,file_url) VALUES($1,'room','/uploads/room-fixture.png')",[r.body.id]);
 const published=await request('PUT','/rooms/'+r.body.id,{isPublic:true});
 assert.equal(published.status,200,JSON.stringify(published.body));
 const quote=await request('GET','/rooms/'+r.body.id+'/availability?checkIn=2099-12-01&arrivalTime=16:30&stayDays=3');assert.equal(quote.status,200,JSON.stringify(quote.body));assert.deepEqual(quote.body,{available:true,days:3,departureDate:'2099-12-04',arrivalTime:'16:30',nightlyRateCents:125025,totalCents:375075,reservationDepositCents:125025,maxGuests:3});
});
test('transient deposit verified after guest cancellation follows the accepted non-refundable policy',async()=>{
 await transientRoom('non_refundable');const b=await newStay();await accept(b.id);
 assert.equal((await request('POST','/bookings/'+b.id+'/reservation/receipt',{amount:1000,paymentMethod:'gcash',proofImage:proof},1,'tenant')).status,200);
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/cancel',{confirmAction:true,note:'Guest changed travel plans'},1,'tenant')).status,200);
 assert.equal((await request('POST','/bookings/'+b.id+'/reservation/review',{action:'approve',confirmAction:true,receivedConfirmed:true})).status,200);
 const s=await staySummary(b.id);assert.equal(s.status,'cancelled');assert.equal(s.reservation_state,'forfeited');assert.equal(s.refund_due_cents,0);assert.equal(Number(s.transient_forfeit_cents),100000);
});
test('unavailable transient room always requires full refund even when guest cancels under a non-refundable policy',async()=>{
 await transientRoom('non_refundable');const b=await newStay();await accept(b.id);await deposit(b.id);await query("UPDATE rooms SET status='maintenance' WHERE id=1");
 assert.equal((await request('POST','/bookings/'+b.id+'/transient/cancel',{confirmAction:true,note:'Room is unavailable now'},1,'tenant')).status,200);const s=await staySummary(b.id);assert.equal(s.refund_due_cents,100000);assert.equal(Number(s.transient_forfeit_cents),0);
});
test('tenant day stays enforce one full day, retain selected arrival time, and calculate departure on the server',async()=>{
 await transientRoom();for(const extra of [{stayDays:0},{stayDays:0.5},{stayDays:1.5},{stayDays:366},{arrivalTime:''},{arrivalTime:'25:00'},{moveInDate:'2020-01-01'}])assert.equal((await stayRequest(1,extra)).status,400);
 assert.equal((await query('SELECT * FROM bookings')).rowCount,0);
 const b=await newStay({arrivalTime:'16:30',stayDays:1});assert.equal(b.tenant_scheduled,true);assert.equal(b.check_in_time,'16:30:00');assert.equal(b.check_out_time,'16:30:00');assert.equal(b.stay_nights,1);assert.equal(Number(b.stay_total_cents),100000);const s=await staySummary(b.id);assert.equal(s.move_out_date,'2099-12-02');
});
test('arrival-time availability rejects even a one-minute overlap and permits exact back-to-back stays',async()=>{
 await transientRoom();const b=await newStay({arrivalTime:'16:30',stayDays:1});await accept(b.id);
 assert.equal((await stayRequest(2,{moveInDate:'2099-12-02',arrivalTime:'16:29',stayDays:1})).status,409);
 const after=await stayRequest(2,{moveInDate:'2099-12-02',arrivalTime:'16:30',stayDays:1});assert.equal(after.status,201,JSON.stringify(after.body));assert.equal((await accept(after.body.id)).status,200);
 const quote=await request('GET','/rooms/1/availability?checkIn=2099-12-02&arrivalTime=16:00&stayDays=1');assert.equal(quote.body.available,false);
});
test('legacy property-time agreements retain their original arrival and departure windows',async()=>{
 await transientRoom();const b=await newStay({arrivalTime:'14:00',stayDays:1});await accept(b.id);await query("UPDATE bookings SET tenant_scheduled=FALSE,check_out_time='12:00' WHERE id=$1",[b.id]);
 assert.equal((await stayRequest(2,{moveInDate:'2099-12-02',arrivalTime:'11:59',stayDays:1})).status,409);
 assert.equal((await stayRequest(2,{moveInDate:'2099-12-02',arrivalTime:'12:00',stayDays:1})).status,201);
});
test('pending duplicate requests use exact times rather than just calendar boundaries',async()=>{
 await transientRoom();await newStay({arrivalTime:'16:30',stayDays:1});assert.equal((await stayRequest(1,{moveInDate:'2099-12-02',arrivalTime:'16:29',stayDays:1})).status,409);assert.equal((await stayRequest(1,{moveInDate:'2099-12-02',arrivalTime:'16:30',stayDays:1})).status,201);
});


test('owner deactivation hides public rooms and blocks new requests without breaking accepted reservation payments',async()=>{
 const booking=await held();await query('UPDATE boarding_houses SET owner_deactivated=TRUE WHERE id=1');
 const listing=await request('GET','/rooms');assert.equal(listing.status,200,JSON.stringify(listing.body));assert.equal(listing.body.length,0);
 const next=await apply(2);assert.equal(next.status,409);assert.match(next.body.message,/deactivated/);
 const payment=await record(booking.id);assert.equal(payment.status,200,JSON.stringify(payment.body));assert.equal((await state(booking.id)).status,'confirmed');assert.equal((await query('SELECT * FROM leases')).rowCount,1);
});


test('transient payment settings accept only published windows and snapshot the chosen quote',async()=>{
 await transientRoom();
 for(const hours of [2,4,6,12]){
  const r=await request('PUT','/rooms/1',{roomType:'transient',reservationHoldHours:hours});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.reservation_hold_hours,hours);
 }
 for(const hours of [0,3,24,1.5,true])assert.equal((await request('PUT','/rooms/1',{roomType:'transient',reservationHoldHours:hours})).status,400);
 const b=await newStay();assert.equal(b.reservation_hold_hours,12);
 const stale=await stayRequest(2,{reservationQuote:{feeCents:100000,policy:'refundable',note:'',holdHours:4}});
 assert.equal(stale.status,409);
 const before=Date.now(),r=await accept(b.id);assert.equal(r.status,200,JSON.stringify(r.body));
 const deadline=Date.parse(r.body.reservation_expires_at);assert.ok(deadline>=before+12*3600000&&deadline<Date.now()+12*3600000+1000);
 await request('PUT','/rooms/1',{roomType:'transient',reservationHoldHours:6});
 assert.equal(new Date((await state(b.id)).reservation_expires_at).getTime(),deadline);assert.equal((await state(b.id)).reservation_hold_hours,12);
});

test('default upgrade changes future listing windows without changing pending or accepted agreements',async()=>{
 await transientRoom();const a=await newStay(),b=(await stayRequest(2,{moveInDate:'2099-12-05'})).body;
 await accept(a.id);const original=Date.parse((await state(a.id)).reservation_expires_at);
 await query(fs.readFileSync(path.join(__dirname,'../../database/migrations/20261116-transient-payment-windows.sql'),'utf8'));
 assert.equal((await query('SELECT reservation_hold_hours FROM rooms WHERE id=1')).rows[0].reservation_hold_hours,4);
 assert.equal((await state(a.id)).reservation_hold_hours,2);assert.equal(Date.parse((await state(a.id)).reservation_expires_at),original);
 const accepted=await accept(b.id);assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.equal(accepted.body.reservation_hold_hours,2);
 const future=await newStay({moveInDate:'2099-12-10'});assert.equal(future.reservation_hold_hours,4);
});

test('transient acceptance caps payment at arrival in Philippine time, including legacy same-day requests',async()=>{
 await transientRoom();const b=await newStay();
 await query("UPDATE bookings SET move_in_date=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::date,move_out_date=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::date+3,check_in_time=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::time,check_out_time=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::time,tenant_scheduled=FALSE WHERE id=$1",[b.id]);
 const arrival=(await query("SELECT (move_in_date+check_in_time) AT TIME ZONE 'Asia/Manila' AS arrival FROM bookings WHERE id=$1",[b.id])).rows[0].arrival;
 const r=await accept(b.id);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(Date.parse(r.body.reservation_expires_at),arrival.getTime());
 const mail=(await queuedReservationMail())[0];assert.equal(mail.expires_at.getTime(),arrival.getTime());
 assert.equal(JSON.parse(require('../../src/shared/secret-box').open(mail.payload,'auth-mail:'+mail.id)).deadline,new Date(arrival).toISOString());
 const other=(await stayRequest(2,{moveInDate:'2099-12-10'})).body;
 await query("UPDATE bookings SET move_in_date=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::date,move_out_date=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::date+3,check_in_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time,check_out_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time,tenant_scheduled=FALSE WHERE id=$1",[other.id]);
 assert.equal((await accept(other.id)).status,409);assert.equal((await state(other.id)).status,'pending');
});

test('declined transient proof reopens only until arrival and never extends an arrived stay',async()=>{
 await transientRoom();const b=await newStay();await accept(b.id);
 assert.equal((await request('POST','/bookings/'+b.id+'/reservation/receipt',{amount:1000,paymentMethod:'gcash',proofImage:proof},1,'tenant')).status,200);
 await query("UPDATE bookings SET move_in_date=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::date,move_out_date=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::date+3,check_in_time=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::time,check_out_time=(NOW() AT TIME ZONE 'Asia/Manila'+INTERVAL '30 minutes')::time WHERE id=$1",[b.id]);
 const decline=()=>request('POST','/bookings/'+b.id+'/reservation/review',{action:'decline',confirmAction:true,note:'No matching transfer found'});
 assert.equal((await decline()).status,200);
 const s=await state(b.id),arrival=(await query("SELECT (move_in_date+check_in_time) AT TIME ZONE 'Asia/Manila' AS arrival FROM bookings WHERE id=$1",[b.id])).rows[0].arrival;
 assert.equal(s.status,'awaiting_payment');assert.equal(new Date(s.reservation_expires_at).getTime(),arrival.getTime());
 assert.equal((await request('POST','/bookings/'+b.id+'/reservation/receipt',{amount:1000,paymentMethod:'gcash',proofImage:proof},1,'tenant')).status,200);
 await query("UPDATE bookings SET move_in_date=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::date,move_out_date=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::date+3,check_in_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time,check_out_time=(NOW() AT TIME ZONE 'Asia/Manila'-INTERVAL '1 minute')::time WHERE id=$1",[b.id]);
 assert.equal((await decline()).status,200);assert.equal((await state(b.id)).status,'expired');
});

test('payment reminders are tenant-only, deduplicated across concurrent ticks, and stop after proof',async()=>{
 await transientRoom();const b=await newStay();await accept(b.id);
 const tick=()=>require('../../src/features/bookings/reservation-payments').tick({query,connect});
 const reminders=()=>query("SELECT * FROM account_notifications WHERE event_key LIKE 'reservation-payment-due:%'");
 await tick();assert.equal((await reminders()).rowCount,0);
 await query("UPDATE bookings SET reservation_expires_at=NOW()+INTERVAL '45 minutes' WHERE id=$1",[b.id]);
 await Promise.all([tick(),tick()]);await tick();const all=await reminders();assert.equal(all.rowCount,1);
 assert.equal(Number(all.rows[0].recipient_id),1);assert.deepEqual(all.rows[0].target,{type:'booking',recordId:Number(b.id)});assert.match(all.rows[0].message,/Philippine time/);
 assert.equal((await request('POST','/bookings/'+b.id+'/reservation/receipt',{amount:1000,paymentMethod:'gcash',proofImage:proof},1,'tenant')).status,200);
 await query("UPDATE bookings SET reservation_expires_at=NOW()+INTERVAL '20 minutes' WHERE id=$1",[b.id]);await tick();assert.equal((await reminders()).rowCount,1);
 await query("UPDATE bookings SET status='awaiting_payment',reservation_state='unpaid',reservation_expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[b.id]);await tick();assert.equal((await reminders()).rowCount,1);assert.equal((await state(b.id)).status,'expired');
});

test('monthly bookings keep their independent window and receive no transient reminder',async()=>{
 const b=await held();await query("UPDATE bookings SET reservation_expires_at=NOW()+INTERVAL '30 minutes' WHERE id=$1",[b.id]);
 await require('../../src/features/bookings/reservation-payments').tick({query,connect});
 assert.equal((await query("SELECT * FROM account_notifications WHERE event_key LIKE 'reservation-payment-due:%'")).rowCount,0);
 assert.equal((await state(b.id)).reservation_hold_hours,24);
});

const archiveBookings = (bookings, archived = true, sub = 1, role = 'tenant', extra = {}) =>
  request('POST','/bookings/mine/archive',{bookings,archived,confirmAction:true,...extra},sub,role);

test('tenant archive preserves linked leases/payments and owner visibility; restore is reversible', async () => {
  const b=await paid();
  await query("UPDATE bookings SET status='completed' WHERE id=$1",[b.id]);
  await query("UPDATE leases SET status='ended' WHERE booking_id=$1",[b.id]);
  const before=(await query('SELECT * FROM payments WHERE booking_id=$1 ORDER BY id',[b.id])).rows;
  const leases=(await query('SELECT * FROM leases WHERE booking_id=$1',[b.id])).rows;
  const result=await archiveBookings([{id:b.id,expectedStatus:'completed'}]);
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert(result.body.bookings[0].tenant_archived_at);
  assert.equal((await state(b.id)).status,'completed');
  assert.deepEqual((await query('SELECT * FROM payments WHERE booking_id=$1 ORDER BY id',[b.id])).rows,before);
  assert.deepEqual((await query('SELECT * FROM leases WHERE booking_id=$1',[b.id])).rows,leases);
  const own=await request('GET','/bookings',null,1,'tenant');
  assert.equal(own.status,200,JSON.stringify(own.body));
  assert.equal(own.body.find(row=>row.id===b.id).tenant_archive_eligible,true);
  assert.equal(own.body.find(row=>row.id===b.id).tenant_has_payment_history,true);
  const ownerList=await request('GET','/bookings',null,7,'owner');
  assert.equal(ownerList.status,200,JSON.stringify(ownerList.body));
  assert(ownerList.body.some(row=>row.id===b.id),'Owner must still see the booking');
  assert.equal((await archiveBookings([{id:b.id,expectedStatus:'completed'}],false)).status,200);
  assert.equal((await state(b.id)).tenant_archived_at,null);
  // Archiving does not loosen permanent deletion rules.
  assert.equal((await request('POST','/bookings/mine/deletions',{confirmDeletion:true,bookings:[{id:b.id,expectedStatus:'completed'}]},1,'tenant')).status,400);
});

test('all finished statuses can be archived when there is no financial work; live statuses cannot',async()=>{
  for(const status of ['cancelled','rejected','expired','completed','pending','awaiting_payment','payment_review','confirmed','checked_in']){
    const b=await pending();
    await query('UPDATE bookings SET status=$2 WHERE id=$1',[b.id,status]);
    const result=await archiveBookings([{id:b.id,expectedStatus:status}]);
    assert.equal(result.status,['cancelled','rejected','expired','completed'].includes(status)?200:400,status+': '+JSON.stringify(result.body));
    await query("UPDATE bookings SET status='rejected' WHERE id=$1",[b.id]);
  }
});

test('archive rejects pending payments and reservation/transient refunds without hiding records',async()=>{
  const b=await held();
  const receipt=await request('POST',`/bookings/${b.id}/reservation/receipt`,{amount:500,paymentMethod:'gcash',proofImage:proof},1,'tenant');
  assert.equal(receipt.status,200,JSON.stringify(receipt.body));
  await query("UPDATE bookings SET status='cancelled',reservation_state='cancelled' WHERE id=$1",[b.id]);
  assert.equal((await archiveBookings([{id:b.id,expectedStatus:'cancelled'}])).status,409);
  await query("UPDATE payments SET payment_status='failed' WHERE booking_id=$1",[b.id]);
  for(const state of ['refund_review','refund_required','under_review']){
    await query('UPDATE bookings SET reservation_state=$2 WHERE id=$1',[b.id,state]);
    assert.equal((await archiveBookings([{id:b.id,expectedStatus:'cancelled'}])).status,409,state);
  }
  await query("UPDATE bookings SET reservation_state='refunded',transient_refund_cents=100 WHERE id=$1",[b.id]);
  assert.equal((await archiveBookings([{id:b.id,expectedStatus:'cancelled'}])).status,409);
  await query('UPDATE bookings SET transient_refund_cents=0 WHERE id=$1',[b.id]);
  assert.equal((await archiveBookings([{id:b.id,expectedStatus:'cancelled'}])).status,200);
});

test('archive is tenant scoped, explicitly confirmed and atomic for mixed selections',async()=>{
  const b=await pending();
  await query("UPDATE bookings SET status='cancelled' WHERE id=$1",[b.id]);
  const own={id:b.id,expectedStatus:'cancelled'};
  assert.equal((await archiveBookings([own],true,7,'owner')).status,403);
  assert.equal((await archiveBookings([own],true,9,'admin')).status,403);
  assert.equal((await archiveBookings([own],true,2,'tenant')).status,404);
  assert.equal((await archiveBookings([own],true,1,'tenant',{confirmAction:false})).status,400);
  assert.equal((await archiveBookings([own,own])).status,400);
  assert.equal((await archiveBookings([own,{id:99999,expectedStatus:'cancelled'}])).status,404);
  assert.equal((await archiveBookings([{...own,expectedStatus:'expired'}])).status,409);
  assert.equal((await state(b.id)).tenant_archived_at,null);
  const other=await pending();
  await query("UPDATE bookings SET status='expired',reservation_state='refund_required' WHERE id=$1",[other.id]);
  assert.equal((await archiveBookings([own,{id:other.id,expectedStatus:'expired'}])).status,409);
  assert.equal((await state(b.id)).tenant_archived_at,null);
});

test('concurrent archive attempts serialize and late financial work resurfaces an archived record',async()=>{
  const b=await pending();
  await query("UPDATE bookings SET status='expired' WHERE id=$1",[b.id]);
  const record={id:b.id,expectedStatus:'expired'};
  const results=await Promise.all([archiveBookings([record]),archiveBookings([record])]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  await query("UPDATE bookings SET reservation_state='refund_review' WHERE id=$1",[b.id]);
  const detail=await request('GET','/bookings/'+b.id,null,1,'tenant');
  assert.equal(detail.status,200,JSON.stringify(detail.body));
  assert(detail.body.tenant_archived_at);
  assert.equal(detail.body.tenant_archive_eligible,false,'UI must show unresolved archived records in Active');
  // Restore must be allowed even if the booking now needs attention.
  assert.equal((await archiveBookings([record],false)).status,200);
  assert.equal((await state(b.id)).tenant_archived_at,null);
});

test('monthly and transient declines keep the agreed payment terms and return the reason to the tenant',async()=>{
 for(const transient of [false,true]){
  if(transient)await transientRoom();
  const booking=transient?await newStay():await pending();
  const result=await request('PUT','/bookings/'+booking.id,{status:'rejected',declineReason:'The requested arrival is unavailable.'});assert.equal(result.status,200,JSON.stringify(result.body));
  const saved=await state(booking.id);assert.equal(saved.status,'rejected');assert.equal(saved.reservation_state,'cancelled');assert.equal(saved.decline_reason,'The requested arrival is unavailable.');assert.equal(Number(saved.reservation_fee_cents),Number(booking.reservation_fee_cents));
  const history=(await query("SELECT note FROM reservation_audit_events WHERE booking_id=$1 AND action='request_declined'",[booking.id])).rows;assert.equal(history[0].note,saved.decline_reason);
 }
});

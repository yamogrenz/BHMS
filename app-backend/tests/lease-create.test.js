const assert = require('node:assert/strict');
const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
const originalResendKey=process.env.RESEND_API_KEY;
delete process.env.RESEND_API_KEY; // Never send a real email from route tests.
process.env.JWT_SECRET = 'manual-lease-test-secret';
let queries, room, tenant, conflict, failInsert, released, createdValues, placeholder, invitationValues, availableSlots;
let testClock=Date.now();
// Each independent case gets a fresh rate-limit window without changing production limits.
beforeEach(()=>{testClock+=3600001;mock.method(Date,'now',()=>testClock);});
afterEach(()=>mock.restoreAll());
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.includes('FOR UPDATE OF r,bh')) return { rows: room ? [room] : [] };
  if (sql.includes('AS available_slots')) return { rows: availableSlots===null?[]:[{available_slots:availableSlots}] };
  if (sql.includes('FROM users WHERE')) return { rows: tenant ? [tenant] : [] };
  if (sql.startsWith('INSERT INTO users')) {placeholder=values;tenant={id:2,role:'tenant',is_active:false,account_status:'pending_invitation'};return {rows:[tenant]};}
  if (sql.startsWith('INSERT INTO tenant_lease_invitations')) {invitationValues=values;return {rows:[{id:41,expires_at:'2030-01-01T00:00:00Z'}]};}
  if (sql.startsWith('SELECT 1 FROM bookings')) return { rows: [], rowCount: conflict ? 1 : 0 };
  if (sql.startsWith('INSERT INTO bookings')) { createdValues = values; return { rows: [{ id: 21 }] }; }
  if (sql.startsWith('INSERT INTO leases')) { if (failInsert) throw new Error('Insert failed'); return { rows: [{ id: 31 }] }; }
  if (sql.startsWith('SELECT l.*')) return { rows: [{ id: 31, tenant_id:2,tenant_email:'maria@example.com',room_number:'101',boarding_house_name:'Sunset House',booking_id: 21, start_date: '2026-10-01', monthly_rate: 1500, status: tenant?.account_status==='pending_invitation'?'pending_verification':'active', booking_status: 'confirmed', rent_payments: [] }] };
  return { rows: [], rowCount: 1 };
};
require.cache[require.resolve('../routes/helpers')] = { id: require.resolve('../routes/helpers'), filename: require.resolve('../routes/helpers'), loaded: true,
  exports: { db: { query, connect: async () => ({ query, release: () => released++ }) }, isAdmin: user => user.role === 'admin' } };
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/leases', require('../routes/leases/leases.routes'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/leases`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; if(originalResendKey===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=originalResendKey; });
beforeEach(() => { queries = []; room = { id: 3, property_status: 'approved', status: 'available', capacity: 5 }; availableSlots=4; tenant = { id: 2,role:'tenant',is_active:true,account_status:'active' }; conflict = failInsert = false; released = 0;placeholder=null;invitationValues=null; });
const body = { roomId: 3, tenantEmail: ' Maria@example.com ', startDate: '2026-10-01', endDate: null, monthlyRate: '1500.00', depositAmount: '1500.00', numberOfOccupants: 1, notes: ' Agreed terms ', termsConfirmed: true };
const create = (changes = {}, role = 'owner') => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}` }, body: JSON.stringify({ ...body, ...changes }) });
test('owner creates a linked confirmed booking and lease atomically, using server identity and no payment', async () => {
  const response = await create({ ownerId: 99, tenantId: 99 }); assert.equal(response.status, 201);
  const result = await response.json(); assert.equal(result.id, 31); assert.equal(result.booking_id, 21);
  assert.equal(queries[0].sql, 'BEGIN');assert.match(queries[1].sql,/pg_advisory_xact_lock/);assert.deepEqual(queries[1].values,['maria@example.com']);assert.deepEqual(queries[2].values, [3, 7]);
  assert.match(queries[2].sql, /bh.owner_id=\$2 FOR UPDATE OF r,bh/);
  const lookup = queries.find(item => item.sql.includes('FROM users WHERE')); assert.deepEqual(lookup.values, ['Maria@example.com']);
  assert.match(lookup.sql, /account_status FROM users.*FOR UPDATE/);
  assert.match(createdValues[0], /^LS-[A-F0-9]{20}$/); assert.equal(createdValues[2], 2); assert.equal(createdValues.at(-1), 'Agreed terms');
  assert.equal(createdValues[5],1);
  const lease = queries.find(item => item.sql.startsWith('INSERT INTO leases')); assert.deepEqual(lease.values, [21, 2, 7, 3, '2026-10-01', null, '1500.00','active']);
  assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
  assert(!queries.some(item => /INSERT INTO payments|UPDATE payments/.test(item.sql)));
});
for (const role of ['tenant', 'admin', 'guest']) test(`${role} cannot manually add leases`, async () => { assert.equal((await create({}, role)).status, 403); assert.equal(queries.length, 0); });
test('omitted occupant count defaults to one tenant',async()=>{assert.equal((await create({numberOfOccupants:undefined})).status,201);assert.equal(createdValues[5],1);});
for(const count of [0,2,5,1.5,true,null,[]])test(`new leases reject a non-single tenant count: ${JSON.stringify(count)}`,async()=>{assert.equal((await create({numberOfOccupants:count})).status,400);assert.equal(queries.length,0);});
for (const [name, changes] of Object.entries({ room: { roomId: '3x' }, email: { tenantEmail: 'invalid' }, start: { startDate: '2026-02-30' }, end: { endDate: '2026-09-01' }, sameDay: { endDate: '2026-10-01' }, negative: { monthlyRate: -1 }, precision: { monthlyRate: '1.001' }, deposit: { depositAmount: -10 }, count: { numberOfOccupants: 1.5 }, consent: { termsConfirmed: false }, notes: { notes: 'a'.repeat(3001) } }))
  test(`rejects invalid ${name} before accessing the database`, async () => { assert.equal((await create(changes)).status, 400); assert.equal(queries.length, 0); });
test('room not owned by caller is not available for creation', async () => { room = null; assert.equal((await create()).status, 404); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1); });
test('blocks unavailable rooms and unapproved properties', async () => {
  room.status = 'maintenance'; assert.equal((await create()).status, 409);
  room.status = 'available'; room.property_status = 'pending'; assert.equal((await create()).status, 409);
  assert(!queries.some(item => item.sql.startsWith('INSERT')));
});
test('enforces capacity and rejects inactive established accounts without creating placeholders', async () => {
  assert.equal((await create({ numberOfOccupants: 6 })).status, 400);
  tenant.is_active=false; assert.equal((await create()).status, 409); assert(!queries.some(item => item.sql.startsWith('INSERT')));
});
test('an unregistered email creates an unclaimed placeholder and pending lease, never blocks on absent email configuration',async()=>{
  tenant=null;const previous=process.env.RESEND_API_KEY;delete process.env.RESEND_API_KEY;
  try { const response=await create();assert.equal(response.status,201);const record=await response.json();assert.equal(record.status,'pending_verification');assert.equal(record.current_payment_status,'not_due');assert.equal(record.invitation.delivery_status,'failed');
    assert(placeholder[1].startsWith('$2'));assert.equal(placeholder[0],'Maria@example.com');assert.equal(invitationValues[0],2);assert.equal(invitationValues[1],31);assert.match(invitationValues[2],/^[a-f0-9]{64}$/);
    assert.equal(queries.find(item=>item.sql.startsWith('INSERT INTO leases')).values.at(-1),'pending_verification');
    assert(queries.findIndex(item=>item.sql==='COMMIT')<queries.findIndex(item=>item.sql.startsWith('UPDATE tenant_lease_invitations SET delivery_status')));
    assert(!queries.some(item=>/INSERT INTO payments|UPDATE payments/.test(item.sql)));
  } finally {if(previous===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=previous;}
});
test('reuses an existing pending profile instead of creating another tenant',async()=>{tenant={id:2,role:'tenant',is_active:false,account_status:'pending_invitation'};const response=await create();assert.equal(response.status,201);assert.equal((await response.json()).status,'pending_verification');assert.equal(placeholder,null);});
test('does not turn another role into a tenant or an active lease',async()=>{tenant.role='owner';assert.equal((await create()).status,409);assert(!queries.some(item=>item.sql.startsWith('INSERT')));});
test('protects overlapping unprocessed or unlinked bookings without writes', async () => {
  conflict = true; assert.equal((await create()).status, 409);
  const overlap = queries.find(item => item.sql.startsWith('SELECT 1 FROM bookings'));
  assert.match(overlap.sql, /'pending','confirmed','checked_in'/); assert.deepEqual(overlap.values, [3, '2026-10-01', null]);
  assert.match(overlap.sql,/NOT EXISTS.*SELECT 1 FROM leases/s);assert.match(overlap.sql,/l.status IN \('active','pending_verification'\) AND b.status IN \('confirmed','checked_in'\)/);
  assert(!queries.some(item => item.sql.startsWith('INSERT'))); assert.equal(queries.at(-1).sql, 'ROLLBACK');
});
test('checks remaining inventory after locking the room and allows its final free slot',async()=>{
  availableSlots=1;assert.equal((await create()).status,201);assert.equal(createdValues[5],1);
  const lockIndex=queries.findIndex(item=>item.sql.includes('FOR UPDATE OF r,bh'));
  const inventoryIndex=queries.findIndex(item=>item.sql.includes('AS available_slots'));
  assert(inventoryIndex>lockIndex);assert.deepEqual(queries[inventoryIndex].values,[3]);
  assert.match(queries[inventoryIndex].sql,/l.status IN \('active', 'pending_verification'\)/);
});
for(const slots of [0,null])test(`a full or missing room inventory (${slots}) rolls back before creating a tenant or lease`,async()=>{
  availableSlots=slots;const response=await create();assert.equal(response.status,409);assert.match((await response.json()).message,/no available slots/);
  assert(!queries.some(item=>item.sql.startsWith('INSERT')));assert.equal(queries.at(-1).sql,'ROLLBACK');
});
test('rolls back the linked booking if creating the lease fails', async () => {
  failInsert = true; const response = await create(); assert.equal(response.status, 500);
  assert.match((await response.json()).message, /No changes were saved/); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1);
  assert(!queries.some(item => item.sql === 'COMMIT'));
});
test('supports fixed lease dates', async () => { assert.equal((await create({ endDate: '2027-01-01' })).status, 201); assert.equal(createdValues[4], '2027-01-01'); });
test('rejects unauthenticated creation', async () => { assert.equal((await fetch(url, { method: 'POST' })).status, 401); assert.equal(queries.length, 0); });

const assert = require('node:assert/strict');
const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
const originalResendKey=process.env.RESEND_API_KEY;
delete process.env.RESEND_API_KEY; // Never send a real email from route tests.
process.env.JWT_SECRET = 'manual-lease-test-secret';
let queries, room, tenant, failInsert, released, createdValues, placeholder, invitationValues, availableSlots, reservedOccupants, pendingBookings, serializeRoom, roomQueue, overlappingLease;
let testClock=Date.now();
// Each independent case gets a fresh rate-limit window without changing production limits.
beforeEach(()=>{testClock+=3600001;mock.method(Date,'now',()=>testClock);});
afterEach(()=>mock.restoreAll());
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.includes('FOR UPDATE OF r,bh')) return { rows: room ? [room] : [] };
  if (sql.includes('AS available_slots')) return { rows: availableSlots===null?[]:[{available_slots:availableSlots}] };
  if (sql.startsWith('SELECT id,role,is_active,account_status FROM users WHERE')) return { rows: tenant ? [tenant] : [] };
  if (sql.startsWith('INSERT INTO users')) {placeholder=values;tenant={id:2,role:'tenant',is_active:false,account_status:'pending_invitation'};return {rows:[tenant]};}
  if (sql.startsWith('INSERT INTO tenant_lease_invitations')) {invitationValues=values;return {rows:[{id:41,expires_at:'2030-01-01T00:00:00Z'}]};}
  if (sql.includes('SELECT 1 FROM leases') && sql.includes('AND tenant_id=$2')) return { rows: overlappingLease ? [{ '?column?': 1 }] : [] };
  if (sql.includes('AS reserved_occupants')) return { rows: [{reserved_occupants:reservedOccupants}] };
  if (sql.startsWith('INSERT INTO bookings')) { createdValues = values; return { rows: [{ id: 21 }] }; }
  if (sql.startsWith('INSERT INTO leases')) { if (failInsert) throw new Error('Insert failed'); if(serializeRoom)availableSlots--; return { rows: [{ id: 31 }] }; }
  if (sql.startsWith('SELECT l.*')) return { rows: [{ id: 31, tenant_id:2,tenant_email:'maria@example.com',room_number:'101',boarding_house_name:'Sunset House',booking_id: 21, start_date: '2026-10-01', monthly_rate: 1500, status: tenant?.account_status==='pending_invitation'?'pending_verification':'active', booking_status: 'confirmed', rent_payments: [] }] };
  return { rows: [], rowCount: 1 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = { id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { query, connect: async () => {
    let unlock;
    return {query:async(sql,values)=>{
      if(serializeRoom && sql.includes('FOR UPDATE OF r,bh')) {
        const previous=roomQueue;roomQueue=new Promise(resolve=>unlock=resolve);await previous;
      }
      return query(sql,values);
    },release:()=>{released++;unlock?.();}};
  } }, isAdmin: user => user.role === 'admin' } };
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/leases', require('../../src/features/leases/leases.routes.js'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/leases`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; if(originalResendKey===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=originalResendKey; });
beforeEach(() => { queries = []; room = { id: 3, property_status: 'approved', status: 'available', capacity: 5 }; availableSlots=4; reservedOccupants=0; pendingBookings=[];serializeRoom=false;roomQueue=Promise.resolve();tenant = { id: 2,role:'tenant',is_active:true,account_status:'active' }; failInsert = false; released = 0;placeholder=null;invitationValues=null; });
beforeEach(() => { overlappingLease = false; });
const body = { roomId: 3, tenantEmail: ' Maria@example.com ', startDate: '2026-10-01', endDate: null, monthlyRate: '1500.00', depositMonths: 1, numberOfOccupants: 1, notes: ' Agreed terms ', termsConfirmed: true };
const create = (changes = {}, role = 'owner') => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}` }, body: JSON.stringify({ ...body, ...changes }) });
test('owner creates a linked confirmed booking and lease atomically, using server identity and no payment', async () => {
  const response = await create({ ownerId: 99, tenantId: 99 }); assert.equal(response.status, 201);
  const result = await response.json(); assert.equal(result.id, 31); assert.equal(result.booking_id, 21);
  assert.equal(queries[0].sql, 'BEGIN');assert.match(queries[1].sql,/pg_advisory_xact_lock/);assert.deepEqual(queries[1].values,['maria@example.com']);assert.deepEqual(queries[2].values, [3, 7]);
  assert.match(queries[2].sql, /bh.owner_id=\$2 FOR UPDATE OF r,bh/);
  const lookup = queries.find(item => item.sql.includes('FROM users WHERE')); assert.deepEqual(lookup.values, ['Maria@example.com']);
  assert.match(lookup.sql, /account_status FROM users.*FOR UPDATE/);
  assert.match(createdValues[0], /^LS-[A-F0-9]{20}$/); assert.equal(createdValues[2], 2); assert.equal(createdValues[8], 'Agreed terms');
  assert.equal(createdValues[5],1);assert.equal(createdValues[7],1500);assert.equal(createdValues[9],1);
  const lease = queries.find(item => item.sql.startsWith('INSERT INTO leases')); assert.deepEqual(lease.values, [21, 2, 7, 3, '2026-10-01', null, '1500.00','lease_start',null,'active']);
  assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
  assert(!queries.some(item => /INSERT INTO payments|UPDATE payments/.test(item.sql)));
});
for (const role of ['tenant', 'admin', 'guest']) test(`${role} cannot manually add leases`, async () => { assert.equal((await create({}, role)).status, 403); assert.equal(queries.length, 0); });

for (const timing of ['lease_start','after_first_month','month_start','month_end']) test(`owner can select ${timing} without creating payments`, async () => {
  assert.equal((await create({ rentDueTiming: timing })).status,201);
  assert.equal(queries.find(item=>item.sql.startsWith('INSERT INTO leases')).values[7],timing);
  assert(!queries.some(item=>/INSERT INTO payments|UPDATE payments/.test(item.sql)));
});
test('custom first due date is stored separately from the lease start date',async()=>{
  assert.equal((await create({rentDueTiming:'custom',rentDueDate:'2026-11-25'})).status,201);
  const values=queries.find(item=>item.sql.startsWith('INSERT INTO leases')).values;
  assert.equal(values[4],'2026-10-01');assert.equal(values[7],'custom');assert.equal(values[8],'2026-11-25');
});
test('records an existing tenancy using its original start and first date to bill', async () => {
  const response = await create({
    existingTenancy: true,
    startDate: '2020-08-01',
    rentDueTiming: 'custom',
    rentDueDate: '2020-12-01',
  });
  assert.equal(response.status, 201);
  const { values } = queries.find(item => item.sql.startsWith('INSERT INTO leases'));
  assert.equal(values[4], '2020-08-01');
  assert.deepEqual(values.slice(7, 9), ['custom', '2020-12-01']);
  assert(!queries.some(item => /INSERT INTO payments|UPDATE payments/.test(item.sql)));
});
test('rejects existing tenancies without a custom first due date or with a future move-in', async () => {
  assert.equal((await create({ existingTenancy: true, startDate: '2020-08-01' })).status, 400);
  assert.equal((await create({ existingTenancy: true, startDate: '2099-01-01', rentDueTiming: 'custom', rentDueDate: '2099-02-01' })).status, 400);
  assert.equal(queries.length, 0);
});
test('manual creation rejects a second overlapping lease for the same tenant and room', async () => {
  overlappingLease = true;
  const response = await create();
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /Open the existing lease/);
  const lookup = queries.find(item => item.sql.includes('AND tenant_id=$2'));
  assert.deepEqual(lookup.values, [3, 2, body.startDate, null]);
  assert.match(lookup.sql, /status IN \('active','pending_verification'\)/);
  assert(!queries.some(item => item.sql.startsWith('INSERT')));
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
});
for(const changes of [{rentDueDate:null},{rentDueDate:'2026-09-30'},{rentDueDate:'2026-02-30'},{rentDueDate:'2026-11-01',endDate:'2026-11-01'}])
  test(`invalid custom create date ${JSON.stringify(changes)} never starts a transaction`,async()=>{
    assert.equal((await create({rentDueTiming:'custom',...changes})).status,400);assert.equal(queries.length,0);
  });
for (const timing of ['',null,true,'other']) test(`invalid due schedule ${timing} is rejected before database access`, async () => {
  assert.equal((await create({rentDueTiming:timing})).status,400);assert.equal(queries.length,0);
});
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
    assert(placeholder[1].startsWith('$argon2id$'));assert.equal(placeholder[0],'Maria@example.com');assert.equal(invitationValues[0],2);assert.equal(invitationValues[1],31);assert.match(invitationValues[2],/^[a-f0-9]{64}$/);
    assert.equal(queries.find(item=>item.sql.startsWith('INSERT INTO leases')).values.at(-1),'pending_verification');
    assert(queries.findIndex(item=>item.sql==='COMMIT')<queries.findIndex(item=>item.sql.startsWith('UPDATE tenant_lease_invitations SET delivery_status')));
    assert(!queries.some(item=>/INSERT INTO payments|UPDATE payments/.test(item.sql)));
  } finally {if(previous===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=previous;}
});
test('reuses an existing pending profile instead of creating another tenant',async()=>{tenant={id:2,role:'tenant',is_active:false,account_status:'pending_invitation'};const response=await create();assert.equal(response.status,201);assert.equal((await response.json()).status,'pending_verification');assert.equal(placeholder,null);});
test('does not turn another role into a tenant or an active lease',async()=>{tenant.role='owner';assert.equal((await create()).status,409);assert(!queries.some(item=>item.sql.startsWith('INSERT')));});
for(const tenantId of [2,99])test(`same-day pending requests for tenant ${tenantId} do not block a lease or change the request`,async()=>{
  pendingBookings=[{id:12,room_id:3,tenant_id:tenantId,status:'pending',move_in_date:body.startDate,move_out_date:null,number_of_occupants:1}];
  const before=structuredClone(pendingBookings);availableSlots=1;
  assert.equal((await create()).status,201);assert.deepEqual(pendingBookings,before);
  const reservations=queries.find(item=>item.sql.includes('AS reserved_occupants'));
  assert.match(reservations.sql,/b.status IN \('confirmed','checked_in'\)/);assert(!reservations.sql.includes("'pending'"));
  assert.deepEqual(reservations.values,[3,body.startDate,null]);
  assert(!queries.some(item=>/^(UPDATE|DELETE).*bookings/.test(item.sql)));
  assert.equal(queries.filter(item=>item.sql.startsWith('INSERT INTO bookings')).length,1);assert.match(createdValues[0],/^LS-/);
});

test('accepted unlinked bookings reserve their own slots rather than blocking the whole shared room',async()=>{
  availableSlots=2;reservedOccupants=1;assert.equal((await create()).status,201);
  const reservations=queries.find(item=>item.sql.includes('AS reserved_occupants'));
  assert.match(reservations.sql,/SUM\(b.number_of_occupants\)/);assert.match(reservations.sql,/NOT EXISTS.*SELECT 1 FROM leases/s);
  assert.match(reservations.sql,/l.status IN \('active','pending_verification'\)/);
  assert.match(reservations.sql,/b.move_in_date < COALESCE\(\$3::date,'infinity'\)/);
  assert.match(reservations.sql,/COALESCE\(b.move_out_date,'infinity'\) > \$2::date/);
});

for(const count of [2,3,null,-1,'invalid'])test(`accepted reservations with occupied or unknown inventory (${count}) prevent overbooking`,async()=>{
  availableSlots=2;reservedOccupants=count;assert.equal((await create()).status,409);
  assert(!queries.some(item=>item.sql.startsWith('INSERT')));assert.equal(queries.at(-1).sql,'ROLLBACK');
});

test('pending requests do not bypass a full room',async()=>{
  availableSlots=0;pendingBookings=[{id:12,status:'pending',move_in_date:body.startDate}];const before=structuredClone(pendingBookings);
  assert.equal((await create()).status,409);assert.deepEqual(pendingBookings,before);assert(!queries.some(item=>item.sql.startsWith('INSERT')));
});

test('competing manual leases recheck capacity after the room lock and only one gets the last slot',async()=>{
  serializeRoom=true;room.capacity=1;availableSlots=1;
  const responses=await Promise.all([create(),create({tenantEmail:'other@example.com'})]);
  assert.deepEqual(responses.map(response=>response.status).sort(),[201,409]);assert.equal(availableSlots,0);
  assert.equal(queries.filter(item=>item.sql.startsWith('INSERT INTO leases')).length,1);
  assert.equal(queries.filter(item=>item.sql==='COMMIT').length,1);assert.equal(queries.filter(item=>item.sql==='ROLLBACK').length,1);assert.equal(released,2);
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
for (const months of [0,1,2]) test(`lease creation derives ${months} deposit months and ignores supplied amounts`,async()=>{
  const response=await create({depositMonths:months,monthlyRate:'1234.57',depositAmount:999});
  assert.equal(response.status,201);assert.equal(createdValues[7],Math.round(123457*months)/100);assert.equal(createdValues[9],months);
  assert(!queries.some(item=>/INSERT INTO payments|UPDATE payments/.test(item.sql)));
});
for(const depositMonths of [null,true,-1,3,1.5,[]])test(`invalid lease deposit rule ${JSON.stringify(depositMonths)}`,async()=>{
  assert.equal((await create({depositMonths})).status,400);assert.equal(queries.length,0);
});

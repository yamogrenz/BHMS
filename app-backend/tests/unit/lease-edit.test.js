const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { manilaToday } = require('../../src/features/payments/rent-reminders');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'lease-edit-test-secret';
const version = 'a'.repeat(32);
const base = { id: 1, booking_id: 11, room_id: 3, tenant_id: 2, owner_id: 7, start_day: '2026-01-10', start_date: '2026-01-10', end_day: null, end_date: null, monthly_rate: 1500, deposit_amount: 1500, deposit_months:1, number_of_occupants: 1, capacity: 5, status: 'active', booking_status: 'confirmed', edit_version: version, notes: '' };
let queries, lease, conflict, failure, released;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.includes('FOR UPDATE')) return { rows: lease ? [{ ...lease }] : [] };
  if (sql.startsWith('SELECT 1 FROM bookings')) return { rows: [], rowCount: conflict ? 1 : 0 };
  if (sql.startsWith('UPDATE leases')) {
    Object.assign(lease, { monthly_rate: values[1], end_date: values[2], rent_due_timing: values[3], rent_due_date: values[4] });
    return { rows: [{ id: 1 }], rowCount: failure === 'lease-count' ? 0 : 1 };
  }
  if (sql.startsWith('UPDATE bookings')) {
    if (failure === 'booking') throw new Error('Private database details');
    Object.assign(lease, { deposit_amount: values[2], deposit_months: values[6], number_of_occupants: values[3], notes: values[4], edit_version: 'b'.repeat(32) });
    return { rows: [{ id: 11 }], rowCount: failure === 'booking-count' ? 0 : 1 };
  }
  if (sql.startsWith('SELECT l.*')) return { rows: failure === 'missing-result' ? [] : [{ ...lease, rent_payments: [] }] };
  if (sql.startsWith('INSERT INTO account_notifications') && failure === 'notification') throw new Error('Notification failed');
  if (sql === 'COMMIT' && failure === 'commit') throw new Error('Commit failed');
  return { rows: [], rowCount: 0 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = { id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { connect: async () => ({ query, release: () => released++ }) }, isAdmin: user => user.role === 'admin' } };
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/leases', require('../../src/features/leases/leases.routes.js'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/leases`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
beforeEach(() => { queries = []; lease = { ...base }; conflict = false; failure = ''; released = 0; });
const draft = { confirmEdit: true, expectedVersion: version, monthlyRate: 1800, depositMonths: 1, numberOfOccupants: 1, endDate: null, notes: ' New desk ' };
const edit = (body = draft, role = 'owner', id = '1') => fetch(`${url}/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}` }, body: JSON.stringify(body) });

test('SQL binding: changing lease notes leaves the booking update text unchanged', async () => {
  const statements = [];
  for (const notes of ["Tenant's new desk", 'Shelf for room 104']) {
    lease = { ...base };
    queries = [];
    assert.equal((await edit({ ...draft, notes })).status, 200);
    const update = queries.find(q => q.sql.startsWith('UPDATE bookings'));
    assert.match(update.sql, /notes=\$5\b/);
    assert.equal(update.values[4], notes);
    assert.ok(queries.every(q => !q.sql.includes(notes)));
    statements.push(update.sql);
  }
  assert.equal(statements[0], statements[1]);
});

test('schedule-only edits persist, participate in concurrency checks and preserve existing receipts', async () => {
  for (const timing of ['month_start','month_end']) {
    lease={...base};queries=[];
    const response=await edit({...draft,monthlyRate:1500,depositAmount:500,notes:'',rentDueTiming:timing});
    assert.equal(response.status,200);assert.equal((await response.json()).rent_due_timing,timing);
    assert.match(queries.find(item=>item.sql.includes('FOR UPDATE')).sql,/l.rent_due_timing/);
    assert(!queries.some(item=>/^(UPDATE|INSERT|DELETE).*payments/.test(item.sql)));
  }
});
test('older API clients preserve the saved schedule when editing other fields', async () => {
  lease.rent_due_timing='month_end';
  assert.equal((await edit()).status,200);
  assert.equal(queries.find(item=>item.sql.startsWith('UPDATE leases')).values[3],'month_end');
});
test('custom dates are edited atomically and retained by older clients editing other fields',async()=>{
  const response=await edit({...draft,rentDueTiming:'custom',rentDueDate:'2026-12-25'});assert.equal(response.status,200);
  assert.equal((await response.json()).rent_due_date,'2026-12-25');
  lease.edit_version=version;
  assert.equal((await edit()).status,200);assert.equal(lease.rent_due_date,'2026-12-25');
  lease.edit_version=version;
  assert.equal((await edit({...draft,rentDueTiming:'after_first_month',rentDueDate:null})).status,200);
  assert.equal(lease.rent_due_date,null);
});
test('rejects a custom date before move-in or on/after planned move-out',async()=>{
  for(const extra of [{rentDueDate:'2026-01-09'},{rentDueDate:'2099-02-01',endDate:'2099-02-01'}]){
    queries=[];assert.equal((await edit({...draft,rentDueTiming:'custom',...extra})).status,400);
    assert(!queries.some(item=>item.sql.startsWith('UPDATE')));
  }
});
test('invalid edit schedules are rejected before a transaction begins', async () => {
  for (const timing of ['',null,true,'other']) assert.equal((await edit({...draft,rentDueTiming:timing})).status,400);
  assert.equal(queries.length,0);
});

test('confirmed edits synchronize lease and booking terms atomically, preserving payment history and identity', async () => {
  const response = await edit(); assert.equal(response.status, 200); const updated = await response.json();
  assert.equal(updated.monthly_rate, 1800); assert.equal(updated.deposit_amount, 1800); assert.equal(updated.notes, 'New desk'); assert.equal(updated.edit_version, 'b'.repeat(32));
  assert.equal(updated.status, 'active'); assert.equal(updated.start_date, base.start_date); assert.equal(updated.tenant_id, 2); assert.equal(updated.booking_id, 11);
  assert.equal(queries[0].sql, 'BEGIN'); assert.match(queries[1].sql, /WHERE l.id=\$1 AND bh.owner_id=\$2 FOR UPDATE OF r,b,l,bh/); assert.deepEqual(queries[1].values, [1, 7]);
  const writes = queries.filter(item => /^(UPDATE|INSERT|DELETE) (leases|bookings)/.test(item.sql)); assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].values, [1, 1800, null, 'lease_start', null]); assert.deepEqual(writes[1].values, [11, 1800, 1800, 1, 'New desk', null, 1]);
  assert(!writes.some(item => /payments|SET status|SET tenant_id|SET room_id|SET start_date|SET move_in_date/.test(item.sql)));
  assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
});
test('unchanged dates and occupancy allow notes and rent corrections without blocking existing shared-room bookings', async () => { conflict = true; assert.equal((await edit()).status, 200); assert(!queries.some(item => item.sql.startsWith('SELECT 1 FROM bookings'))); });
test('changed dates check overlapping bookings, excluding the linked booking', async () => {
  assert.equal((await edit({ ...draft, endDate: '2099-01-01' })).status, 200);
  const overlap = queries.find(item => item.sql.startsWith('SELECT 1 FROM bookings'));
  assert.deepEqual(overlap.values, [3, 11, base.start_day, '2099-01-01']); assert.match(overlap.sql, /id<>\$2/);
});
test('conflicting dates and increased occupants are rejected before writing', async () => {
  conflict = true; assert.equal((await edit({ ...draft, numberOfOccupants: 2 })).status, 409);
  assert(!queries.some(item => item.sql.startsWith('UPDATE'))); assert.equal(queries.at(-1).sql, 'ROLLBACK');
});
test('ended lease terms can be corrected without changing the actual end date or reactivating', async () => {
  Object.assign(lease, { status: 'ended', booking_status: 'completed', end_day: '2026-10-01', end_date: '2026-10-01' });
  const response = await edit({ ...draft, endDate: '2026-10-01' }); assert.equal(response.status, 200); assert.equal((await response.json()).status, 'ended');
  assert(!queries.some(item => item.sql.startsWith('SELECT 1 FROM bookings')));
  assert.match(queries.find(item => item.sql.startsWith('UPDATE bookings')).sql, /WHEN \$6::date>move_in_date THEN \$6::date ELSE move_out_date END/);
});
for (const role of ['tenant', 'admin', 'guest']) test(`${role} cannot edit`, async () => { assert.equal((await edit(undefined, role)).status, 403); assert.equal(queries.length, 0); });
for (const changed of [{ confirmEdit: false }, { confirmEdit: 'true' }, { expectedVersion: '' }, { monthlyRate: -1 }, { monthlyRate: '1.001' }, { depositAmount: null }, { numberOfOccupants: 0 }, { numberOfOccupants: 1.5 }, { numberOfOccupants: 32768 }, { endDate: '2026-02-30' }, { notes: null }, { notes: 'x'.repeat(3001) }])
  test(`invalid edit ${Object.keys(changed)[0]} is rejected before database access (${JSON.stringify(changed).slice(0,70)})`, async () => { assert.equal((await edit({ ...draft, ...changed })).status, 400); assert.equal(queries.length, 0); });
for (const id of ['0', '-1', '1junk', '9007199254740993']) test(`rejects invalid ID ${id}`, async () => { assert.equal((await edit(undefined, 'owner', id)).status, 400); assert.equal(queries.length, 0); });
test('missing or non-owned lease returns 404 from the scoped lookup', async () => { lease = null; assert.equal((await edit()).status, 404); assert.equal(released, 1); });
for (const changed of [{ edit_version: 'b'.repeat(32) }, { status: 'cancelled' }, { booking_status: 'rejected' }, { status: 'ended', booking_status: 'confirmed' }, { status: 'ended', booking_status: 'completed', end_day: '2026-10-01' }])
  test(`rejects stale or inconsistent state ${JSON.stringify(changed)}`, async () => { Object.assign(lease, changed); assert.equal((await edit()).status, 409); assert(!queries.some(item => item.sql.startsWith('UPDATE'))); });
test('active end dates must be future dates after the start', async () => { assert.equal((await edit({ ...draft, endDate: manilaToday() })).status, 400); assert(!queries.some(item => item.sql.startsWith('UPDATE'))); });
test('occupant increases cannot exceed room capacity', async () => { assert.equal((await edit({ ...draft, numberOfOccupants: 6 })).status, 400); });
test('unchanged historical occupants do not prevent correcting notes', async () => { lease.capacity = 0; assert.equal((await edit()).status, 200); });
for (const kind of ['booking', 'commit', 'lease-count', 'booking-count', 'missing-result', 'notification']) test(`rolls back ${kind} failure with a safe error`, async () => {
  failure = kind; const response = await edit(); assert.equal(response.status, 500); assert.match((await response.json()).message, /No changes were saved/); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1);
});
test('requires authentication', async () => { assert.equal((await fetch(`${url}/1`, { method: 'PUT' })).status, 401); assert.equal(queries.length, 0); });
test('a legacy lease keeps its nonstandard deposit when no replacement rule is supplied',async()=>{
  lease.deposit_months=null;lease.deposit_amount=500;
  const response=await edit({...draft,depositMonths:undefined,depositAmount:999});assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.deposit_amount,500);assert.equal(body.deposit_months,null);
});
test('explicitly selecting None replaces the requirement without deleting past receipts',async()=>{
  const response=await edit({...draft,depositMonths:0});assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.deposit_amount,0);assert.equal(body.deposit_months,0);
  assert(!queries.some(item=>/^(UPDATE|INSERT|DELETE).*payments/.test(item.sql)));
});
for(const depositMonths of [null,true,-1,3,1.5,[]])test(`invalid edited deposit rule ${JSON.stringify(depositMonths)}`,async()=>{
  assert.equal((await edit({...draft,depositMonths})).status,400);assert.equal(queries.length,0);
});

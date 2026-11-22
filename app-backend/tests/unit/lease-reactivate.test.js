const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { manilaToday } = require('../../src/features/payments/rent-reminders');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'lease-reactivation-test-secret';
let queries, lease, conflict, failure, rowCount, released;
const base = { id: 1, booking_id: 11, tenant_id: 2, owner_id: 7, room_id: 3, start_day: '2026-01-10', start_date: '2026-01-10', booking_start_day: '2026-01-10', status: 'ended', booking_status: 'completed', room_status: 'available', property_status: 'approved', capacity: 5, number_of_occupants: 2, tenant_active: true, tenant_role: 'tenant', monthly_rate: 1500 };
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.includes('FOR UPDATE')) return { rows: lease ? [{ ...lease }] : [] };
  if (sql.startsWith('SELECT 1 FROM bookings')) return { rows: [], rowCount: conflict ? 1 : 0 };
  if (sql.startsWith('UPDATE leases')) { lease.status = 'active'; lease.end_date = values[1]; return { rows: [{ id: 1 }], rowCount }; }
  if (sql.startsWith('UPDATE bookings')) {
    if (failure === 'booking') throw new Error('Private booking details');
    lease.booking_status = 'confirmed'; return { rows: [{ id: 11 }], rowCount };
  }
  if (sql.startsWith('SELECT l.*')) return { rows: [{ ...lease, rent_payments: [] }] };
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
beforeEach(() => { queries = []; lease = { ...base }; conflict = false; failure = ''; rowCount = 1; released = 0; });
const reactivate = (body = { confirmReactivation: true, endDate: null }, role = 'owner', id = '1') => fetch(`${url}/${id}/reactivate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}` }, body: JSON.stringify(body) });
test('restores the same lease and completed booking atomically without changing dates, rates or payments beyond the chosen end date', async () => {
  const response = await reactivate(); assert.equal(response.status, 200); const updated = await response.json();
  assert.equal(updated.status, 'active'); assert.equal(updated.booking_status, 'confirmed'); assert.equal(updated.start_date, base.start_date); assert.equal(updated.monthly_rate, 1500); assert.equal(updated.end_date, null);
  assert.equal(queries[0].sql, 'BEGIN'); assert.match(queries[1].sql, /WHERE l.id=\$1 AND bh.owner_id=\$2 FOR UPDATE OF r,b,l,bh,u/); assert.deepEqual(queries[1].values, [1, 7]);
  const overlap = queries.find(item => item.sql.startsWith('SELECT 1 FROM bookings')); assert.deepEqual(overlap.values, [3, 11, manilaToday(), null]);
  assert.match(overlap.sql, /id<>\$2/); assert.match(overlap.sql, /'pending','confirmed','checked_in'/);
  const writes = queries.filter(item => /^(UPDATE|INSERT|DELETE)/.test(item.sql)); assert.equal(writes.length, 4);
  assert.match(writes[2].sql,/DELETE FROM owner_lease_archives/);assert.deepEqual(writes[2].values,[1,7]);
  assert.match(writes[3].sql,/INSERT INTO lease_lifecycle_events/);assert.equal(writes[3].values[5],'reactivated');
  assert.deepEqual(writes[0].values, [1, null]); assert.deepEqual(writes[1].values, [11, null]);
  assert(!writes.some(item => /payments|monthly_rate|start_date|move_in_date/.test(item.sql)));
  assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
});
test('allows the owner to choose a new future end date', async () => { assert.equal((await reactivate({ confirmReactivation: true, endDate: '2099-01-01' })).status, 200); assert.deepEqual(queries.find(item => item.sql.startsWith('UPDATE leases')).values, [1, '2099-01-01']); });
for (const role of ['tenant', 'admin', 'guest']) test(`${role} cannot reactivate a lease`, async () => { assert.equal((await reactivate(undefined, role)).status, 403); assert.equal(queries.length, 0); });
for (const body of [{}, { confirmReactivation: 'true' }, { confirmReactivation: true, endDate: 'invalid' }, { confirmReactivation: true, endDate: '2026-02-30' }, { confirmReactivation: true, endDate: manilaToday() }, { confirmReactivation: true, endDate: '2020-01-01' }])
  test(`rejects invalid or unconfirmed request ${JSON.stringify(body)}`, async () => { assert.equal((await reactivate(body)).status, 400); assert.equal(queries.length, 0); });
for (const id of ['0', '-1', '1junk', '9007199254740993']) test(`rejects invalid ID ${id}`, async () => { assert.equal((await reactivate(undefined, 'owner', id)).status, 400); assert.equal(queries.length, 0); });
for (const [name, changed] of Object.entries({ active: { status: 'active' }, cancelled: { status: 'cancelled' }, booking: { booking_status: 'confirmed' }, room: { room_status: 'maintenance' }, property: { property_status: 'suspended' }, tenant: { tenant_active: false }, role: { tenant_role: 'owner' }, capacity: { capacity: 1 }, occupants: { number_of_occupants: 0 }, future: { start_day: '2099-01-01' } }))
  test(`blocks invalid ${name} state before any write`, async () => { Object.assign(lease, changed); assert.equal((await reactivate()).status, 409); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(item => item.sql.startsWith('UPDATE'))); });
test('non-owned and missing leases return 404 under the ownership-scoped lookup', async () => { lease = null; assert.equal((await reactivate()).status, 404); assert.equal(released, 1); });
test('an overlapping booking blocks reactivation and preserves the ended record', async () => { conflict = true; assert.equal((await reactivate()).status, 409); assert.equal(lease.status, 'ended'); assert(!queries.some(item => item.sql.startsWith('UPDATE'))); });
for (const kind of ['booking', 'commit', 'row-count']) test(`rolls back on ${kind} failure without claiming success`, async () => { failure = kind; if (kind === 'row-count') rowCount = 0; const response = await reactivate(); assert.equal(response.status, 500); assert.match((await response.json()).message, /No changes were saved/); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1); });
test('requires authentication before database access', async () => { assert.equal((await fetch(`${url}/1/reactivate`, { method: 'POST' })).status, 401); assert.equal(queries.length, 0); });

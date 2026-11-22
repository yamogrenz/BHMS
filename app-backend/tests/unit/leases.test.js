const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'lease-test-secret';
let queries, lease, released, failBooking, failList;
const baseLease = { id: 1, booking_id: 11, tenant_id: 2, owner_id: 7, property_owner_id: 7,
  room_id: 3, start_day: '2026-10-01', start_date: '2026-10-01', status: 'active', booking_status: 'confirmed',
  tenant_name: 'Maria Santos', tenant_email: 'maria@example.com', booking_reference: 'BK-11' };
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (failList && sql.startsWith('SELECT')) throw new Error('Database unavailable');
  if (sql.includes('FOR UPDATE')) return { rows: lease ? [{ ...lease }] : [] };
  if (sql.startsWith('UPDATE leases')) lease = { ...lease, status: 'ended', end_date: values[1] };
  if (sql.startsWith('UPDATE bookings')) {
    if (failBooking) throw new Error('Booking update failed');
    lease.booking_status = 'completed';
  }
  if (sql.startsWith('SELECT')) return { rows: lease ? [lease] : [] };
  return { rows: [], rowCount: 1 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { query, connect: async () => ({ query, release: () => released++ }) }, isAdmin: user => user.role === 'admin' },
};
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/leases', require('../../src/features/leases/leases.routes.js'));
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${server.address().port}/leases`;
});
beforeEach(() => { queries = []; released = 0; failBooking = failList = false; lease = { ...baseLease }; });
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
const headers = (role = 'owner', sub = 7) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` });
const end = (body = { endDate: '2026-10-09' }, role = 'owner', sub = 7, id = '1') => fetch(`${url}/${id}/end`, { method: 'POST', headers: headers(role, sub), body: JSON.stringify(body) });

test('lists full tenant, booking, property and lease details scoped to the current property owner', async () => {
  const response = await fetch(url, { headers: headers() });
  assert.equal(response.status, 200); assert.equal((await response.json())[0].tenant_name, 'Maria Santos');
  assert.match(queries[0].sql, /JOIN bookings/); assert.match(queries[0].sql, /u.email AS tenant_email/);
  assert.match(queries[0].sql, /b.house_rules_accepted/); assert.match(queries[0].sql, /WHERE bh.owner_id=\$1/);
  assert.match(queries[0].sql, /to_char\(l.start_date, 'YYYY-MM-DD'\) AS start_date/);
  assert.match(queries[0].sql, /to_char\(l.end_date, 'YYYY-MM-DD'\) AS end_date/);
  assert.deepEqual(queries[0].values, [7]);
  assert.match(queries[0].sql,/owner_archived_at/);assert.match(queries[0].sql,/a.owner_id=\$1/);
  assert(!queries[0].sql.includes('WHERE bh.owner_id=$1 AND'));
});
test('tenant listing is scoped to the tenant, never an owner id supplied by the client', async () => {
  await fetch(url, { headers: headers('tenant', 2) });
  assert.match(queries[0].sql, /WHERE l.tenant_id=\$1/); assert.deepEqual(queries[0].values, [2]);
  assert(!queries[0].sql.includes('owner_lease_archives'));assert(!queries[0].sql.includes('lease_lifecycle_events'));
});
test('ending a lease atomically completes its booking and conditionally releases its room without deleting history', async () => {
  const response = await end(); assert.equal(response.status, 200);
  const updated = await response.json(); assert.equal(updated.status, 'ended'); assert.equal(updated.booking_status, 'completed'); assert.equal(updated.end_date, '2026-10-09');
  assert.equal(queries[0].sql, 'BEGIN'); assert.match(queries[1].sql, /FOR UPDATE OF r,b,l,bh/);
  assert.deepEqual(queries.find(q => q.sql.startsWith('UPDATE leases')).values, [1, '2026-10-09']);
  const booking = queries.find(q => q.sql.startsWith('UPDATE bookings'));
  assert.deepEqual(booking.values, [11, '2026-10-09']); assert.match(booking.sql, /status='completed'/);
  const room = queries.find(q => q.sql.startsWith('UPDATE rooms'));
  assert.match(room.sql, /status='occupied'/); assert.match(room.sql, /NOT EXISTS \(SELECT 1 FROM leases/);
  assert.match(room.sql, /'pending','confirmed','checked_in'/); assert.deepEqual(room.values, [3]);
  assert(!queries.some(q => q.sql.startsWith('DELETE'))); assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
});
test('same-day ending does not violate the booking strict move-out date constraint', async () => {
  lease.start_day = '2026-10-09'; const response = await end(); assert.equal(response.status, 200);
  assert.match(queries.find(q => q.sql.startsWith('UPDATE bookings')).sql, /CASE WHEN \$2::date > move_in_date THEN \$2::date ELSE move_out_date END/);
});
test('checks current property ownership rather than a stale lease owner snapshot', async () => {
  lease.owner_id = 99; assert.equal((await end()).status, 200);
});
test('rejects another owner and rolls back without writes', async () => {
  assert.equal((await end(undefined, 'owner', 99)).status, 403);
  assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(q => q.sql.startsWith('UPDATE'))); assert.equal(released, 1);
});
test('tenants cannot end a lease even if their id matches the owner id', async () => {
  assert.equal((await end(undefined, 'tenant', 7)).status, 403); assert.equal(queries.length, 0);
});
test('admin can end a lease', async () => { assert.equal((await end(undefined, 'admin', 99)).status, 200); });
for (const [label, body] of [['missing', {}], ['impossible', { endDate: '2026-02-30' }], ['invalid', { endDate: 'not a date' }], ['future', { endDate: '2099-01-01' }]]) {
  test(`rejects ${label} end dates without database writes`, async () => { assert.equal((await end(body)).status, 400); assert.equal(queries.length, 0); });
}
test('rejects invalid ids', async () => { assert.equal((await end(undefined, 'owner', 7, '1abc')).status, 400); assert.equal(queries.length, 0); });
test('rejects an end date before the start date', async () => {
  lease.start_day = '2026-10-10'; assert.equal((await end()).status, 400); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(q => q.sql.startsWith('UPDATE')));
});
test('rejects already ended leases instead of ending them twice', async () => {
  lease.status = 'ended'; assert.equal((await end()).status, 409); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(q => q.sql.startsWith('UPDATE')));
});
test('rejects leases with an inactive booking', async () => { lease.booking_status = 'cancelled'; assert.equal((await end()).status, 409); assert(!queries.some(q => q.sql.startsWith('UPDATE'))); });
test('returns not found and releases the connection', async () => { lease = null; assert.equal((await end()).status, 404); assert.equal(released, 1); });
test('rolls back the entire operation if booking update fails', async () => {
  failBooking = true; assert.equal((await end()).status, 500); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(q => q.sql === 'COMMIT')); assert.equal(released, 1);
});
test('returns a safe JSON error when listing cannot reach the database', async () => { failList = true; const response = await fetch(url, { headers: headers() }); assert.equal(response.status, 500); assert.deepEqual(await response.json(), { message: 'Could not load leases.' }); });
test('rejects unauthenticated lease changes', async () => { assert.equal((await fetch(`${url}/1/end`, { method: 'POST' })).status, 401); assert.equal(queries.length, 0); });

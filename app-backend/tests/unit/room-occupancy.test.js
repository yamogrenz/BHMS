const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'room-occupancy-tests-only';
let queries;
const rooms = [
  { id: 10, capacity: 5, leased_occupants: 1, available_slots: 4 },
  { id: 11, capacity: 5, leased_occupants: 5, available_slots: 0 },
  { id: 12, capacity: 5, leased_occupants: 0, available_slots: 5 },
  { id: 13, capacity: 5, leased_occupants: 4, available_slots: 1 },
];
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { query: async (sql, values) => {
    queries.push({ sql, values });
    const rows = /WHERE r.id=\$1/.test(sql) ? rooms.filter(room => room.id === values[0]) : rooms;
    return { rows, rowCount: rows.length };
  } }, idParam: Number },
};
let server, url;
before(async () => {
  const app = express(); app.use('/rooms', require('../../src/features/rooms/rooms.routes.js'));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  url = `http://127.0.0.1:${server.address().port}/rooms`;
});
beforeEach(() => { queries = []; });
after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
});
const headers = role => ({ Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}` });

for (const endpoint of ['', '/mine', '/10']) test(`room endpoint ${endpoint || '/'} includes aggregate capacity`, async () => {
  const response = await fetch(url + endpoint, { headers: headers('owner') });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), endpoint === '/10' ? rooms[0] : rooms);
  const sql = queries[0].sql;
  assert.match(sql, /SUM\(b.number_of_occupants\)/);
  assert.match(sql, /l.status IN \('active', 'pending_verification'\)/);
  assert.match(sql, /b.status IN \('confirmed', 'checked_in'\)/);
  assert.match(sql, /b.id = l.booking_id AND b.room_id = l.room_id/);
  assert.match(sql, /GREATEST\(r.capacity - COALESCE\(occupancy.leased_occupants, 0\) - COALESCE\(occupancy.held_occupants,0\), 0\)/);
  assert.match(sql,/h.status='payment_review'/);
  assert.match(sql,/reservation_expires_at/);
  // Aggregate leases independently of photos; additional images must not multiply occupants.
  assert.match(sql, /LEFT JOIN LATERAL/);
  if (endpoint !== '/10') {
    assert(sql.indexOf('SUM(b.number_of_occupants)') < sql.indexOf('LEFT JOIN images'));
    assert.match(sql, /GROUP BY[^\n]+occupancy.leased_occupants/);
  }
  assert(!/tenant_name|tenant_email|password_hash/.test(sql));
});
test('keeps public property approval and property filtering', async () => {
  await fetch(url + '?boardingHouseId=3');
  assert.match(queries[0].sql, /bh.status='approved'/);
  assert.match(queries[0].sql, /AND r.boarding_house_id=\$1/);
  assert.match(queries[0].sql,/owner_deactivated/);
  assert.doesNotMatch(queries[0].sql,/permit_verified_year/);
  assert.deepEqual(queries[0].values, ['3']);
});

test('public room cards include property location fields without a separate property request', async () => {
  await fetch(url);
  const sql=queries[0].sql;
  for(const field of ['address_line','barangay','municipality','province']) {
    assert(sql.slice(0,sql.indexOf('FROM rooms')).includes(`bh.${field}`));
    assert(sql.slice(sql.indexOf('GROUP BY')).includes(`bh.${field}`));
  }
});
test('owner inventory is scoped to the authenticated owner', async () => {
  await fetch(url + '/mine', { headers: headers('owner') });
  assert.match(queries[0].sql, /WHERE bh.owner_id = \$1/);
  assert.deepEqual(queries[0].values, [7]);
  assert.match(queries[0].sql, /AS property_amenities/);
  assert.match(queries[0].sql, /FROM boarding_house_amenities bha JOIN amenities a/);
  assert.match(queries[0].sql, /WHERE bha.boarding_house_id = r.boarding_house_id/);
});
test('tenants cannot access another owner inventory endpoint', async () => {
  assert.equal((await fetch(url + '/mine', { headers: headers('tenant') })).status, 403);
  assert.equal(queries.length, 0);
});
test('single-room reads still reject missing and invalid rooms', async () => {
  assert.equal((await fetch(url + '/0')).status, 400);
  assert.equal(queries.length, 0);
  assert.equal((await fetch(url + '/999')).status, 404);
  assert.match(queries[0].sql, /bh.status='approved'/);
});

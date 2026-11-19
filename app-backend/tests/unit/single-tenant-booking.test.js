const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'single-tenant-booking-test';
let queries, lookups, capacity, inserted;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if(sql.startsWith('SELECT r.*'))return {rows:[{id:3,boarding_house_status:'approved',status:'available',capacity,monthly_rate:1500,security_deposit:0}]};
  if(sql.includes('AS available_slots'))return {rows:[{available_slots:capacity}]};
  if(sql.includes('AS reserved_occupants'))return {rows:[{reserved_occupants:0}]};
  if (sql.startsWith('INSERT INTO bookings')) {
    inserted = values;
    return { rows: [{ id: 1, number_of_occupants: values[5] }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { query,connect:async()=>({query,release(){}}) }, isAdmin: user => user.role === 'admin', getRoomWithOwner: async () => {
    lookups++;
    return { id: 3, boarding_house_status: 'approved', status: 'available', capacity, monthly_rate: 1500, security_deposit: 0 };
  } },
};
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/bookings', require('../../src/features/bookings/bookings.routes.js'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/bookings`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
beforeEach(() => { queries = []; lookups = 0; capacity = 5; inserted = null; });
const create = extra => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role: 'tenant', sub: 2 }, process.env.JWT_SECRET)}` },
  body: JSON.stringify({ roomId: 3, moveInDate: '2026-11-01', isOpenEnded: true, primaryPurpose: 'student', houseRulesAccepted: true, ...extra }) });
for (const extra of [{}, { numberOfOccupants: 1 }, { numberOfOccupants: '1' }])
  test(`creates a single-tenant booking with ${JSON.stringify(extra)}`, async () => {
    const response = await create(extra); assert.equal(response.status, 201); assert.equal(inserted[5], 1);
    assert.equal((await response.json()).number_of_occupants, 1);
  });
for (const numberOfOccupants of [0, 2, 5, 1.5, null, true, [], 'invalid'])
  test(`rejects non-single occupant count ${JSON.stringify(numberOfOccupants)} before writes`, async () => {
    assert.equal((await create({ numberOfOccupants })).status, 400); assert.equal(lookups, 1); assert(!queries.some(q=>/^(INSERT|UPDATE|DELETE)/.test(q.sql)));
  });
test('still rejects a room with no capacity for one tenant', async () => { capacity = 0; assert.equal((await create({})).status, 400); assert.equal(inserted, null); });

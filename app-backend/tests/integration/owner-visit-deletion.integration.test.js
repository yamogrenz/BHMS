const { test, before, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
let client, server, origin;
const previousSecret = process.env.JWT_SECRET;

before(async () => {
  client = await pool.connect();
  // All writes are connection-local temporary data, including transaction rollbacks per test.
  await client.query('SET search_path=pg_temp');
  await client.query(`
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id));
    CREATE TEMP TABLE visit_requests(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id),
      status TEXT,preferred_visit_date DATE,preferred_visit_time TIME,
      confirmed_visit_at TIMESTAMP,proposed_visit_at TIMESTAMP);
  `);
  const tables = await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['boarding_houses'::regclass,'rooms'::regclass,'visit_requests'::regclass])");
  assert(tables.rows.every(row => row.relpersistence === 't'));
  require('../../src/shared/http-helpers').db = { query: (...args) => client.query(...args) };
  process.env.JWT_SECRET = 'owner-visit-deletion-integration-only';
  const app = express();
  app.use(express.json());
  app.use('/visits', require('../../src/features/visits/visits.routes'));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}/visits/bulk`;
});

beforeEach(async () => {
  await client.query('BEGIN');
  await client.query(`SET LOCAL TIME ZONE 'America/New_York';
    INSERT INTO boarding_houses VALUES(1,7),(2,8);
    INSERT INTO rooms VALUES(1,1),(2,2);
    INSERT INTO visit_requests(id,room_id,status,preferred_visit_date,preferred_visit_time)
      SELECT id,room_id,status,scheduled::date,scheduled::time FROM (VALUES
        (1,1,'declined',NULL::timestamp),
        (2,1,'cancelled',NULL::timestamp),
        (3,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '25 hours'),
        (4,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '24 hours'),
        (5,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '24 hours' + INTERVAL '1 microsecond'),
        (6,1,'pending',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 days'),
        (7,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila') + INTERVAL '1 day'),
        (8,1,'approved',NULL::timestamp),
        (9,1,'approved',NULL::timestamp),
        (10,2,'declined',NULL::timestamp),
        (11,2,'approved',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '25 hours'),
        (12,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '23 hours')
      ) AS fixture(id,room_id,status,scheduled);
    UPDATE visit_requests SET preferred_visit_time='10:00' WHERE id=8;
    UPDATE visit_requests SET preferred_visit_date=CURRENT_DATE - 2 WHERE id=9;
  `);
});
afterEach(async () => { await client.query('ROLLBACK'); });
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  client?.release();
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
async function remove(ids, role = 'owner') {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = 'Bearer ' + jwt.sign({ sub: 7, role }, process.env.JWT_SECRET);
  return fetch(origin, { method: 'DELETE', headers, body: JSON.stringify({ ids }) });
}

test('owner deletion permits only declined/cancelled and approved visits at or beyond 24 hours in Manila time', async () => {
  const response = await remove(Array.from({ length: 12 }, (_, i) => i + 1));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).map(row => Number(row.id)).sort((a,b) => a-b), [1,2,3,4]);
  const remaining = await client.query('SELECT id FROM visit_requests ORDER BY id');
  assert.deepEqual(remaining.rows.map(row => Number(row.id)), [5,6,7,8,9,10,11,12]);
});
test('pending, future, incomplete schedules, other owners and the instant before 24 hours stay protected', async () => {
  for (const id of [5,6,7,8,9,10,11,12]) {
    const response = await remove([id]);
    assert.equal(response.status, 409, 'Protected visit ' + id);
    assert.match((await response.json()).message, /24 hours/);
  }
  assert.equal((await client.query('SELECT * FROM visit_requests')).rowCount, 12);
});
test('deletion rechecks the latest status and schedule, preserving a rescheduled approved visit', async () => {
  await client.query("UPDATE visit_requests SET preferred_visit_date=(NOW() AT TIME ZONE 'Asia/Manila')::date + 1 WHERE id=3");
  assert.equal((await remove([3])).status, 409);
  await client.query("UPDATE visit_requests SET status='pending' WHERE id=1");
  assert.equal((await remove([1])).status, 409);
});
test('tenant and unauthenticated requests cannot use owner deletion, and duplicate deletion reports a conflict', async () => {
  assert.equal((await remove([1], null)).status, 401);
  assert.equal((await remove([1], 'tenant')).status, 403);
  assert.equal((await remove([1,1])).status, 200);
  assert.equal((await remove([1])).status, 409);
  assert.equal((await client.query('SELECT * FROM rooms')).rowCount, 2);
});

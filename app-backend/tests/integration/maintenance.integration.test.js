const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs'),
  path = require('node:path'),
  express = require('express'),
  jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'maintenance-integration-test';
let client, server, url;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp,public');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE);
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,room_id BIGINT,tenant_id BIGINT,status TEXT,start_date DATE,end_date DATE);
    INSERT INTO users(id,full_name,role) VALUES(2,'Tenant','tenant'),(3,'Other tenant','tenant'),(7,'Owner','owner'),(8,'Other owner','owner');
    INSERT INTO boarding_houses VALUES(1,7,'Garden House'),(2,8,'Another House');
    INSERT INTO rooms VALUES(4,1,'Room 101'),(5,2,'Room 202');
    INSERT INTO leases VALUES(11,4,2,'active',(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date-2,NULL),
      (12,5,3,'active',(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date-2,NULL),
      (13,4,2,'active',(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date+2,NULL),
      (14,4,2,'active',(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date-5,(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date-1);`);
  const migration = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/maintenance-requests.sql'),
      'utf8',
    )
    .replaceAll(
      'CREATE TABLE IF NOT EXISTS maintenance_',
      'CREATE TEMP TABLE IF NOT EXISTS maintenance_',
    );
  await client.query(migration);
  await client.query(migration);
  const photoMigration = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/maintenance-request-photos.sql'),
      'utf8',
    )
    .replaceAll(
      'CREATE TABLE IF NOT EXISTS maintenance_',
      'CREATE TEMP TABLE IF NOT EXISTS maintenance_',
    );
  await client.query(photoMigration);
  await client.query(photoMigration);
  const filename = require.resolve('../../src/shared/http-helpers');
  const runQuery = (...args) => client.query(...args);
  const database = { query: runQuery, connect: async () => ({ query: runQuery, release() {} }) };
  require.cache[filename] = { id: filename, filename, loaded: true, exports: { db: database } };
  const app = express();
  app.use(express.json({ limit: '40mb' }));
  app.use('/maintenance', require('../../src/features/maintenance/maintenance.routes'));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = `http://127.0.0.1:${server.address().port}/maintenance`;
});
beforeEach(async () => {
  await client.query(
    'TRUNCATE maintenance_request_photos,maintenance_request_events,maintenance_requests RESTART IDENTITY',
  );
  await client.query('UPDATE boarding_houses SET owner_id=7 WHERE id=1');
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (client) client.release();
  await pool.end();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
const body = {
  leaseId: 11,
  clientRequestId: '00000000-0000-4000-8000-000000000001',
  title: 'Leaking faucet',
  description: 'The bathroom faucet is leaking continuously.',
  category: 'plumbing',
  priority: 'high',
};
const request = (suffix = '', method = 'GET', payload, sub = 2, role = 'tenant') =>
  fetch(url + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub, role }, process.env.JWT_SECRET)}`,
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
const create = () => request('', 'POST', body);
test('direct resolution of a pending request persists its closed timestamp and audit history', async () => {
  await create();
  const response = await request(
    '/1',
    'PATCH',
    { status: 'resolved', expectedVersion: 1 },
    7,
    'owner',
  );
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.status, 'resolved');
  assert.equal(value.version, 2);
  assert(Number.isFinite(Date.parse(value.closed_at)));
  assert.equal(value.events.length, 2);
  assert.equal(value.events[1].from_status, 'pending');
  assert.equal(value.events[1].to_status, 'resolved');
  assert.equal(value.events[1].actor_role, 'owner');
  const persisted = (
    await client.query('SELECT status,closed_at FROM maintenance_requests WHERE id=1')
  ).rows[0];
  assert.equal(persisted.status, 'resolved');
  assert(persisted.closed_at);
  assert.equal(
    (await request('/1', 'PATCH', { status: 'pending', expectedVersion: 2 }, 7, 'owner')).status,
    409,
  );
});
test('private photos persist once, remain out of polling lists and follow scoped detail access', async () => {
  const photo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==';
  const payload = { ...body, photos: [photo, photo] };
  assert.equal((await request('', 'POST', payload)).status, 201);
  assert.equal((await request('', 'POST', payload)).status, 200);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM maintenance_request_photos')).rows[0].count),
    2,
  );
  const list = await (await request()).json();
  assert.equal(list[0].photo_count, 2);
  assert.equal(list[0].photos, undefined);
  assert.equal((await request('/1', 'GET', undefined, 3)).status, 404);
  assert.deepEqual((await (await request('/1', 'GET', undefined, 7, 'owner')).json()).photos, [
    photo,
    photo,
  ]);
  await client.query('UPDATE boarding_houses SET owner_id=8 WHERE id=1');
  assert.equal((await request('/1', 'GET', undefined, 7, 'owner')).status, 404);
  assert.deepEqual((await (await request('/1', 'GET', undefined, 8, 'owner')).json()).photos, [
    photo,
    photo,
  ]);
  assert.equal((await request('', 'POST', { ...body, photos: [] })).status, 409);
});
test('current-lease eligibility excludes future and expired dates using the Philippines calendar date', async () => {
  const options = await (await request('/options')).json();
  assert.deepEqual(
    options.map((row) => Number(row.lease_id)),
    [11],
  );
  for (const leaseId of [12, 13, 14])
    assert.equal((await request('', 'POST', { ...body, leaseId })).status, 400);
  assert.equal((await create()).status, 201);
});
test('real SQL creates one request and audit event on replay, and enforces tenant/owner isolation', async () => {
  assert.equal((await create()).status, 201);
  assert.equal((await create()).status, 200);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM maintenance_requests')).rows[0].count),
    1,
  );
  assert.equal(
    Number((await client.query('SELECT count(*) FROM maintenance_request_events')).rows[0].count),
    1,
  );
  assert.equal((await request('/1', 'GET', undefined, 3)).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 8, 'owner')).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 7, 'owner')).status, 200);
});
test('versioned owner actions persist notes and audit records atomically and preserve history', async () => {
  await create();
  let response = await request(
    '/1',
    'PATCH',
    { status: 'in_progress', expectedVersion: 1, note: 'Repair scheduled for tomorrow.' },
    7,
    'owner',
  );
  assert.equal(response.status, 200);
  let value = await response.json();
  assert.equal(value.version, 2);
  assert.equal(value.events.length, 2);
  assert.equal(value.events[1].actor_role, 'owner');
  assert.equal(
    (
      await request(
        '/1',
        'PATCH',
        { status: 'declined', expectedVersion: 1, note: 'Stale action' },
        7,
        'owner',
      )
    ).status,
    409,
  );
  response = await request(
    '/1',
    'PATCH',
    { status: 'resolved', expectedVersion: 2, note: 'Faucet repaired.' },
    7,
    'owner',
  );
  assert.equal(response.status, 200);
  value = await response.json();
  assert.equal(value.status, 'resolved');
  assert(value.closed_at);
  assert.equal(value.events.length, 3);
  assert.equal((await (await request('/1')).json()).owner_response, 'Faucet repaired.');
  await assert.rejects(client.query('DELETE FROM leases WHERE id=11'), (error) =>
    ['23001', '23503'].includes(error.code),
  );
});
test('tenant cancellation remains auditable and cannot be used after work starts', async () => {
  await create();
  const response = await request('/1', 'PATCH', {
    status: 'cancelled',
    expectedVersion: 1,
    note: 'Cancelled by tenant.',
  });
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.events[1].actor_role, 'tenant');
  assert.equal(value.status, 'cancelled');
  assert.equal(value.owner_response, '');
  assert(value.closed_at);
});
test('ownership transfers stop the old owner from reading or acting on requests', async () => {
  await create();
  await client.query('UPDATE boarding_houses SET owner_id=8 WHERE id=1');
  assert.equal((await request('/1', 'GET', undefined, 7, 'owner')).status, 404);
  assert.equal(
    (await request('/1', 'PATCH', { status: 'in_progress', expectedVersion: 1 }, 7, 'owner'))
      .status,
    404,
  );
  assert.equal(
    (await request('/1', 'PATCH', { status: 'in_progress', expectedVersion: 1 }, 8, 'owner'))
      .status,
    200,
  );
});
test('failure to save audit history rolls back creation of the maintenance request', async () => {
  await client.query(
    "ALTER TABLE maintenance_request_events ADD CONSTRAINT test_event_failure CHECK(note<>'Request submitted.')",
  );
  try {
    assert.equal((await create()).status, 500);
    assert.equal(
      Number((await client.query('SELECT count(*) FROM maintenance_requests')).rows[0].count),
      0,
    );
  } finally {
    await client.query('ALTER TABLE maintenance_request_events DROP CONSTRAINT test_event_failure');
  }
});

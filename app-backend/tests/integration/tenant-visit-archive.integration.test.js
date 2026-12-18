process.env.KALIRENT_DATABASE_ADMIN = '1';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const express = require('express'),
  jwt = require('jsonwebtoken'),
  { randomUUID } = require('node:crypto');
const pool = require('../../src/config/database');
const schema = 'kalirent_visit_archive_' + randomUUID().replaceAll('-', '');
const previousSecret = process.env.JWT_SECRET;
let server, origin;
async function connect() {
  const client = await pool.connect();
  await client.query('SET search_path=' + schema);
  return client;
}
async function query(sql, args) {
  const client = await connect();
  try {
    return await client.query(sql, args);
  } finally {
    client.release();
  }
}
before(async () => {
  assert(/^kalirent_visit_archive_[a-f0-9]{32}$/.test(schema));
  await pool.query('CREATE SCHEMA ' + schema);
  await query('CREATE TABLE property_team_events (LIKE public.property_team_events)');
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,profile_image TEXT,public_id UUID DEFAULT gen_random_uuid());
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT);
 CREATE TABLE images(id BIGSERIAL PRIMARY KEY,room_id BIGINT,image_type TEXT,file_url TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE visit_requests(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),status TEXT,preferred_visit_date DATE,preferred_visit_time TIME,message TEXT,created_at TIMESTAMPTZ DEFAULT NOW());`);
  const migration = fs.readFileSync(
    path.join(__dirname, '../../database/migrations/20261116-tenant-visit-archive.sql'),
    'utf8',
  );
  await query(migration);
  await query(migration); // Additive migration is safe to retry outside the ledger.
  await query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261214-visit-scheduling.sql'), 'utf8'));
  require('../../src/shared/http-helpers').db = { query, connect };
  process.env.JWT_SECRET = 'visit-archive-integration-only';
  const app = express();
  app.use(express.json());
  app.use('/visits', require('../../src/features/visits/visits.routes'));
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  origin = 'http://127.0.0.1:' + server.address().port + '/visits';
});
beforeEach(async () => {
  await query(
    'TRUNCATE images,visit_requests,rooms,boarding_houses,users RESTART IDENTITY CASCADE',
  );
  await query(`INSERT INTO users(id,full_name,email,role) VALUES(1,'Tenant','tenant@example.test','tenant'),(2,'Other tenant','other@example.test','tenant'),(7,'Owner','owner@example.test','owner'),(9,'Admin','admin@example.test','admin');
 INSERT INTO boarding_houses VALUES(1,7,'Test house');INSERT INTO rooms VALUES(1,1,'101','bedspace');
 ALTER TABLE visit_requests DISABLE TRIGGER visit_schedule_check;
 INSERT INTO visit_requests(id,room_id,tenant_id,status,preferred_visit_date,preferred_visit_time)
 SELECT id,1,tenant,status,schedule::date,schedule::time FROM (VALUES
 (1,1,'declined',NULL::timestamp),(2,1,'cancelled',NULL::timestamp),(3,1,'pending',NULL::timestamp),
 (4,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila')-INTERVAL '25 hours'),
 (5,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila')+INTERVAL '1 day'),
 (6,2,'declined',NULL::timestamp),(7,1,'approved',NULL::timestamp),
 (8,1,'approved',(NOW() AT TIME ZONE 'Asia/Manila')-INTERVAL '23 hours')) AS fixtures(id,tenant,status,schedule);
 ALTER TABLE visit_requests ENABLE TRIGGER visit_schedule_check;`);
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  assert(/^kalirent_visit_archive_[a-f0-9]{32}$/.test(schema));
  await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
async function request(method, url, body, sub = 1, role = 'tenant', authenticated = true) {
  const response = await fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(authenticated
        ? { Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET) }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
const archive = (visits, archived = true, sub = 1, role = 'tenant', extra = {}) =>
  request('POST', '/mine/archive', { visits, archived, confirmAction: true, ...extra }, sub, role);
const state = async (id) => (await query('SELECT * FROM visit_requests WHERE id=$1', [id])).rows[0];

test('archives declined/cancelled visits and restores without changing schedule, status or owner visibility', async () => {
  const before = await state(1);
  const result = await archive([
    { id: 1, expectedStatus: 'declined' },
    { id: 2, expectedStatus: 'cancelled' },
  ]);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.visits.length, 2);
  assert((await state(1)).tenant_archived_at);
  assert.deepEqual({ ...(await state(1)), tenant_archived_at: null }, before);
  const owner = await request('GET', '', null, 7, 'owner');
  assert.equal(owner.status, 200);
  assert.equal(owner.body.length, 8);
  const tenant = await request('GET', '');
  assert.equal(tenant.body.length, 7);
  assert(tenant.body.find((visit) => Number(visit.id) === 1).tenant_archived_at);
  const other = await request('GET', '', null, 2);
  assert.equal(other.body.length, 1);
  assert.equal(Number(other.body[0].id), 6);
  assert.equal((await archive([{ id: 1, expectedStatus: 'declined' }], false)).status, 200);
  assert.equal((await state(1)).tenant_archived_at, null);
});
test('permits archiving approved visits only 24 hours after their Philippine-time schedule', async () => {
  const list = await request('GET', '');
  assert.equal(list.status, 200);
  assert.equal(list.body.find((visit) => Number(visit.id) === 4).tenant_archive_eligible, true);
  for (const id of [3, 5, 7, 8])
    assert.equal(list.body.find((visit) => Number(visit.id) === id).tenant_archive_eligible, false);
  assert.equal((await archive([{ id: 4, expectedStatus: 'approved' }])).status, 200);
  for (const [id, status] of [
    [3, 'pending'],
    [5, 'approved'],
    [7, 'approved'],
    [8, 'approved'],
  ]) {
    assert.equal((await archive([{ id, expectedStatus: status }])).status, 409);
    assert.equal((await state(id)).tenant_archived_at, null);
  }
});
test('requires authentication, ownership, confirmation, valid ids and limited unique selections', async () => {
  const visits = [{ id: 1, expectedStatus: 'declined' }];
  assert.equal(
    (
      await request(
        'POST',
        '/mine/archive',
        { visits, archived: true, confirmAction: true },
        1,
        'tenant',
        false,
      )
    ).status,
    401,
  );
  assert.equal((await archive(visits, true, 7, 'owner')).status, 403);
  assert.equal((await archive(visits, true, 9, 'admin')).status, 403);
  assert.equal((await archive(visits, true, 2)).status, 404);
  for (const extra of [
    { confirmAction: false },
    { archived: 'true' },
    { visits: [] },
    { visits: [visits[0], visits[0]] },
    { visits: [{ id: -1, expectedStatus: 'declined' }] },
    { visits: Array.from({ length: 101 }, (_, i) => ({ id: i + 1, expectedStatus: 'declined' })) },
  ])
    assert.equal((await archive(visits, true, 1, 'tenant', extra)).status, 400);
  assert.equal((await state(1)).tenant_archived_at, null);
});
test('mixed unauthorized/ineligible/stale selections leave every visit unchanged', async () => {
  for (const other of [
    { id: 6, expectedStatus: 'declined' },
    { id: 3, expectedStatus: 'pending' },
    { id: 2, expectedStatus: 'declined' },
  ]) {
    assert(
      [404, 409].includes((await archive([{ id: 1, expectedStatus: 'declined' }, other])).status),
    );
    assert.equal((await state(1)).tenant_archived_at, null);
  }
  assert.equal((await archive([{ id: 1, expectedStatus: 'declined' }], false)).status, 409);
});
test('concurrent archive requests serialize; changing archive visibility never reopens a visit', async () => {
  const visits = [{ id: 1, expectedStatus: 'declined' }];
  const results = await Promise.all([archive(visits), archive(visits)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal((await archive(visits, false)).status, 200);
  assert.equal((await state(1)).status, 'declined');
});
test('tenant delete still permits only cancelled/declined visits, including archived records', async () => {
  await archive([{ id: 1, expectedStatus: 'declined' }]);
  assert.equal(
    (await request('DELETE', '/mine/bulk', { ids: [1], confirmAction: true })).status,
    200,
  );
  assert.equal(await state(1), undefined);
  assert.equal(
    (await request('DELETE', '/mine/bulk', { ids: [4], confirmAction: true })).status,
    409,
  );
  assert(await state(4));
  assert.equal(
    (await request('DELETE', '/mine/bulk', { ids: [6], confirmAction: true })).status,
    409,
  );
  assert(await state(6));
});

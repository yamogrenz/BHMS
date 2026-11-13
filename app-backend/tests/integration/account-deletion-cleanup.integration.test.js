const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
let client, server, origin;

before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,is_active BOOLEAN,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT);
    CREATE TEMP TABLE payments(id BIGINT PRIMARY KEY,booking_id BIGINT);
    CREATE TEMP TABLE visit_requests(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,tenant_id BIGINT,owner_id BIGINT);
    CREATE TEMP TABLE chat_conversations(id BIGINT PRIMARY KEY,
      tenant_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,owner_id BIGINT REFERENCES users(id) ON DELETE RESTRICT);
    CREATE TEMP TABLE chat_messages(id BIGINT PRIMARY KEY,conversation_id BIGINT REFERENCES chat_conversations(id) ON DELETE CASCADE,
      sender_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,body TEXT);
    CREATE TEMP TABLE chat_inbox_state(conversation_id BIGINT REFERENCES chat_conversations(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
    CREATE TEMP TABLE room_availability_waitlist(id BIGINT PRIMARY KEY,tenant_id BIGINT REFERENCES users(id) ON DELETE CASCADE,status TEXT);
    CREATE TEMP TABLE owner_payment_accounts(owner_id BIGINT);
    CREATE TEMP TABLE owner_linked_payment_accounts(owner_id BIGINT);
    CREATE TEMP TABLE maintenance_requests(tenant_id BIGINT,owner_id BIGINT);
    CREATE TEMP TABLE maintenance_request_events(actor_id BIGINT);
    CREATE TEMP TABLE payment_gateway_attempts(owner_id BIGINT);
    CREATE TEMP TABLE images(owner_id BIGINT,property_id BIGINT,room_id BIGINT);
  `);
  const helpers = require('../../src/shared/http-helpers');
  helpers.db = {
    query: (...args) => client.query(...args),
    async connect() {
      return { query: (...args) => client.query(...args), release() {} };
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/users', require('../../src/features/users/user-deletions.routes').router);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  origin = 'http://127.0.0.1:' + server.address().port + '/users';
});

beforeEach(async () => {
  await client.query(`TRUNCATE users,boarding_houses,rooms,bookings,payments,visit_requests,leases,
    chat_conversations,chat_messages,chat_inbox_state,room_availability_waitlist CASCADE;
    INSERT INTO users VALUES(1,'Admin','admin@example.test','admin',TRUE),(2,'Tenant','tenant@example.test','tenant',TRUE),
    (3,'Owner','owner@example.test','owner',TRUE),(4,'Other tenant','other@example.test','tenant',TRUE);
    INSERT INTO chat_conversations VALUES(11,2,3),(12,4,3);
    INSERT INTO chat_messages VALUES(101,12,4,'Preserve this other conversation');
    INSERT INTO room_availability_waitlist VALUES(1,2,'cancelled'),(2,2,'notified');`);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
});

async function request(path, method = 'GET', body, role = 'admin') {
  ({route:path,body}=await require('../helpers/public-user-fixture').requestReferences(client,path,body));
  const token = jwt.sign({ sub: 1, role }, process.env.JWT_SECRET, { expiresIn: '5m' });
  return fetch(origin + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
const remove = (ids) => request('/bulk-delete', 'POST', { userIds: ids, confirmDeletion: true });
async function hidden() {
  await client.query('INSERT INTO chat_inbox_state VALUES(11,2,NOW(),NULL)');
}

test('removed empty conversations do not block the preview; checking changes no records', async () => {
  await hidden();
  const response = await request('/deletion-check?ids=2');
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.canDelete, true);
  assert.equal(result.accounts[0].linkedRecordCounts.conversations, 0);
  assert.equal((await client.query('SELECT * FROM chat_conversations')).rowCount, 2);
});

test('confirmed deletion cleans removed empty threads and waitlists, preserving other participants and real messages', async () => {
  await hidden();
  assert.equal((await remove([2])).status, 200);
  assert.deepEqual(
    (await client.query('SELECT id FROM users ORDER BY id')).rows.map((row) => row.id),
    ['1', '3', '4'],
  );
  assert.deepEqual(
    (await client.query('SELECT id FROM chat_conversations')).rows.map((row) => row.id),
    ['12'],
  );
  assert.equal(
    (await client.query('SELECT * FROM room_availability_waitlist WHERE tenant_id=2')).rowCount,
    0,
  );
  assert.equal((await client.query('SELECT * FROM chat_inbox_state WHERE user_id=2')).rowCount, 0);
  assert.equal(
    (await client.query('SELECT body FROM chat_messages WHERE id=101')).rows[0].body,
    'Preserve this other conversation',
  );
});

test('visible and archived empty conversations remain protected', async () => {
  for (const archived of [false, true]) {
    if (archived) await client.query('INSERT INTO chat_inbox_state VALUES(11,2,NULL,NOW())');
    assert.equal((await (await request('/deletion-check?ids=2')).json()).canDelete, false);
    assert.equal((await remove([2])).status, 409);
  }
  assert.equal((await client.query('SELECT * FROM users')).rowCount, 4);
});

test('a removed conversation containing the other participant messages still blocks deletion', async () => {
  await hidden();
  await client.query("INSERT INTO chat_messages VALUES(102,11,3,'Shared message history')");
  const preview = await (await request('/deletion-check?ids=2')).json();
  assert.equal(preview.canDelete, false);
  assert.equal(preview.accounts[0].linkedRecordCounts.conversations, 1);
  assert.equal((await remove([2])).status, 409);
  assert.equal((await client.query('SELECT * FROM chat_messages WHERE id=102')).rowCount, 1);
});

test('business dependencies abort bulk deletion before cleanup and leave all selected accounts intact', async () => {
  await hidden();
  await client.query('INSERT INTO bookings VALUES(1,4,NULL)');
  assert.equal((await remove([2, 4])).status, 409);
  assert.equal((await client.query('SELECT * FROM users')).rowCount, 4);
  assert.equal((await client.query('SELECT * FROM chat_conversations WHERE id=11')).rowCount, 1);
  assert.equal((await client.query('SELECT * FROM room_availability_waitlist')).rowCount, 2);
});

test('tenant and owner cannot delete accounts or trigger thread cleanup', async () => {
  await hidden();
  for (const role of ['tenant', 'owner']) {
    assert.equal(
      (await request('/bulk-delete', 'POST', { userIds: [2], confirmDeletion: true }, role)).status,
      403,
    );
  }
  assert.equal((await client.query('SELECT * FROM chat_conversations WHERE id=11')).rowCount, 1);
});

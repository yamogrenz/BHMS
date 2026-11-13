const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const { publicUserId } = require('../../src/shared/public-user-id');
let client, server, origin, references, initial;
const secret = process.env.JWT_SECRET;
const migration = fs.readFileSync(
  path.join(__dirname, '../../database/migrations/20261111-user-public-ids.sql'),
  'utf8',
);
async function seed() {
  await client.query(`TRUNCATE users,chat_conversations,chat_inbox_state,legacy_links CASCADE;
    INSERT INTO users(id,full_name,email,role,owner_verification_status) VALUES
      (1,'Administrator','admin@example.test','admin','not_required'),
      (2,'Tenant','tenant@example.test','tenant','not_required'),
      (7,'Owner','owner@example.test','owner','pending'),
      (8,'Other owner','other@example.test','owner','approved');
    INSERT INTO legacy_links(user_id) VALUES(1),(2),(7);`);
  references = new Map(
    (await client.query('SELECT id,public_id FROM users')).rows.map((row) => [
      Number(row.id),
      row.public_id,
    ]),
  );
}
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,password_hash TEXT,
    phone_number TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',
    owner_verification_status TEXT,owner_onboarding_required BOOLEAN DEFAULT FALSE,
    owner_application_status TEXT DEFAULT 'not_required',owner_application_version INTEGER DEFAULT 0,
    mobile_verification_status TEXT DEFAULT 'pending',email_verified_at TIMESTAMPTZ,
    profile_image TEXT,permit_image TEXT,government_id_image TEXT,business_documents JSONB DEFAULT '[]',
    onboarding_profile JSONB,owner_review_reason TEXT,owner_submitted_at TIMESTAMPTZ,owner_reviewed_at TIMESTAMPTZ,
    session_version INTEGER DEFAULT 0,password_changed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE legacy_links(user_id BIGINT REFERENCES users(id));
    CREATE TEMP TABLE owner_application_documents(id BIGINT,user_id BIGINT,kind TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE chat_conversations(id BIGSERIAL PRIMARY KEY,tenant_id BIGINT REFERENCES users(id),
      owner_id BIGINT REFERENCES users(id),tenant_last_read_id BIGINT DEFAULT 0,owner_last_read_id BIGINT DEFAULT 0,
      updated_at TIMESTAMPTZ DEFAULT NOW(),UNIQUE(tenant_id,owner_id));
    CREATE TEMP TABLE chat_inbox_state(conversation_id BIGINT REFERENCES chat_conversations(id),user_id BIGINT,
      deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);`);
  await client.query(
    "INSERT INTO users(id,full_name,email,role) VALUES(42,'Legacy','legacy@example.test','tenant');INSERT INTO legacy_links VALUES(42)",
  );
  const beforeIds = (await client.query('SELECT id FROM users')).rows;
  await client.query(migration);
  const first = (await client.query('SELECT id,public_id FROM users')).rows;
  await client.query(migration);
  initial = {
    beforeIds,
    first,
    second: (await client.query('SELECT id,public_id FROM users')).rows,
    links: (await client.query('SELECT user_id FROM legacy_links')).rows,
  };
  assert(
    (await client.query("SELECT relpersistence FROM pg_class WHERE oid='users'::regclass")).rows[0]
      .relpersistence === 't',
  );
  require('../../src/shared/http-helpers').db = {
    query: (...args) => client.query(...args),
    connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
  };
  process.env.JWT_SECRET = 'public-user-id-integration-only';
  const app = express();
  app.use(express.json());
  app.use('/users', require('../../src/features/users/users.routes'));
  app.use('/messages', require('../../src/features/messages/messages.routes'));
  app.use((error, _req, res, _next) =>
    res.status(error.status || 500).json({ message: error.message }),
  );
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(seed);
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (secret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = secret;
});
async function request(url, { role = 'admin', sub = 1, method = 'GET', body } = {}) {
  return fetch(origin + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(role
        ? { Authorization: 'Bearer ' + jwt.sign({ sub, role }, process.env.JWT_SECRET) }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
test('migration assigns stable random UUIDv4 IDs to legacy accounts without changing keys or foreign links', async () => {
  assert.deepEqual(initial.beforeIds, [{ id: '42' }]);
  assert.deepEqual(initial.first, initial.second);
  assert(publicUserId(initial.first[0].public_id));
  assert.equal(initial.first[0].id, '42');
  assert.deepEqual(initial.links, [{ user_id: '42' }]);
  const values = [...references.values()];
  assert(values.every(publicUserId));
  assert.equal(new Set(values).size, 4);
  await assert.rejects(
    client.query('UPDATE users SET public_id=$1 WHERE id=2', [references.get(7)]),
    { code: '23505' },
  );
  await assert.rejects(client.query('UPDATE users SET public_id=NULL WHERE id=2'), {
    code: '23502',
  });
});
test('numeric, malformed and non-v4 user references are rejected instead of resolving a numeric prefix', async () => {
  for (const value of ['2', '2extra', '00000000-0000-0000-0000-000000000002', 'not-a-user']) {
    assert.equal((await request('/users/' + value)).status, 400);
    assert.equal(
      (await request('/users/' + value, { method: 'PUT', body: { fullName: 'Changed' } })).status,
      400,
    );
    assert.equal(
      (await request('/users/' + value, { method: 'DELETE', body: { confirmDeletion: true } }))
        .status,
      400,
    );
  }
  assert.equal((await request('/users/deletion-check?ids=2')).status, 400);
  assert.equal(
    (
      await request('/users/bulk-delete', {
        method: 'POST',
        body: { userIds: [2], confirmDeletion: true },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request('/users/bulk-delete', {
        method: 'POST',
        body: {
          userIds: [references.get(2), references.get(2).toUpperCase()],
          confirmDeletion: true,
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request('/users/bulk-delete', {
        role: 'tenant',
        sub: 2,
        method: 'POST',
        body: { userIds: [references.get(8)], confirmDeletion: true },
      })
    ).status,
    403,
  );
  assert.equal((await request('/users/' + references.get(2), { role: null })).status, 401);
  assert.equal(
    (await client.query('SELECT full_name FROM users WHERE id=2')).rows[0].full_name,
    'Tenant',
  );
});
test('UUID knowledge grants no profile access or role changes to another user', async () => {
  assert.equal(
    (await request('/users/' + references.get(2), { role: 'tenant', sub: 2 })).status,
    200,
  );
  for (const method of ['GET', 'PUT'])
    assert.equal(
      (
        await request('/users/' + references.get(8), {
          role: 'tenant',
          sub: 2,
          method,
          ...(method === 'PUT' ? { body: { fullName: 'Changed' } } : {}),
        })
      ).status,
      403,
    );
  assert.equal(
    (
      await request('/users/' + references.get(2), {
        role: 'tenant',
        sub: 2,
        method: 'PUT',
        body: { role: 'admin' },
      })
    ).status,
    403,
  );
  assert.equal((await request('/users/' + references.get(8))).status, 200);
});
test('own profile updates retain both identifiers and ignore attempts to replace them', async () => {
  const reference = references.get(2);
  const response = await request('/users/' + reference, {
    role: 'tenant',
    sub: 2,
    method: 'PUT',
    body: { fullName: 'Updated Tenant', id: 7, public_id: references.get(8) },
  });
  assert.equal(response.status, 200);
  const user = await response.json();
  assert.equal(user.id, '2');
  assert.equal(user.public_id, reference);
  assert.equal(user.full_name, 'Updated Tenant');
});
test('admin directory and legacy owner reviews use UUID references while preserving integer relationships', async () => {
  const listed = await request('/users');
  assert.equal(listed.status, 200);
  const data = await listed.json();
  assert((Array.isArray(data) ? data : data.records).every((user) => publicUserId(user.public_id)));
  assert.equal(
    (
      await request('/users/owner-verifications', {
        method: 'POST',
        body: { verificationStatus: 'approved', owners: [{ id: 7, expectedStatus: 'pending' }] },
      })
    ).status,
    400,
  );
  const response = await request('/users/owner-verifications', {
    method: 'POST',
    body: {
      verificationStatus: 'approved',
      owners: [{ id: references.get(7), expectedStatus: 'pending' }],
    },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json())[0].public_id, references.get(7));
  assert.deepEqual((await client.query('SELECT user_id FROM legacy_links ORDER BY user_id')).rows, [
    { user_id: '1' },
    { user_id: '2' },
    { user_id: '7' },
  ]);
});
test('messaging accepts UUID recipients, rejects numeric IDs and preserves contact restrictions', async () => {
  const options = { role: 'tenant', sub: 2 };
  assert.equal((await request('/messages/contacts/8', options)).status, 400);
  assert.equal(
    (
      await request('/messages/conversations', {
        ...options,
        method: 'POST',
        body: { contactId: 8 },
      })
    ).status,
    400,
  );
  assert.equal((await request('/messages/contacts/' + references.get(7), options)).status, 404);
  const contact = await request('/messages/contacts/' + references.get(8), options);
  assert.equal(contact.status, 200);
  assert.equal((await contact.json()).public_id, references.get(8));
  const response = await request('/messages/conversations', {
    ...options,
    method: 'POST',
    body: { contactId: references.get(8) },
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await client.query('SELECT tenant_id,owner_id FROM chat_conversations')).rows, [
    { tenant_id: '2', owner_id: '8' },
  ]);
  assert.equal(
    (
      await request('/messages/conversations', {
        ...options,
        method: 'POST',
        body: { contactId: references.get(2) },
      })
    ).status,
    404,
  );
});

require('../helpers/password-breach-mock');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../../src/config/database');
const { updateAdmin, updateAdminInTransaction } = require('../../scripts/database/update-admin');
const { hashPassword, verifyPassword } = require('../../src/shared/passwords');
let client, oldHash;
const db = {
  async connect() {
    return { query: (...args) => client.query(...args), release() {} };
  },
};
const settings = {
  ADMIN_ID: '3',
  ADMIN_EMAIL: 'replacement@example.test',
  ADMIN_PASSWORD: 'tangerine orchard river 987!',
};

before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name VARCHAR(150),email VARCHAR(255) UNIQUE,role VARCHAR(20),password_hash VARCHAR(255),
    password_changed_at TIMESTAMPTZ,updated_at TIMESTAMPTZ,email_verified_at TIMESTAMPTZ,session_version INTEGER,
    mfa_secret TEXT,mfa_recovery_codes JSONB,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE auth_sessions(id BIGINT PRIMARY KEY,user_id BIGINT,revoked_at TIMESTAMPTZ);
    CREATE TEMP TABLE auth_events(user_id BIGINT,event TEXT,account_hash TEXT,ip_hash TEXT);`);
  oldHash = await hashPassword('previous river orchard 123!');
});
beforeEach(async () => {
  await client.query('TRUNCATE users,auth_sessions,auth_events');
  await client.query(
    `INSERT INTO users(id,full_name,email,role,password_hash,email_verified_at,session_version,mfa_secret,mfa_recovery_codes)
    VALUES(3,'Existing administrator','original@example.test','admin',$1,NOW(),4,'encrypted-mfa-fixture','["hashed-recovery-fixture"]'),
    (5,'Existing tenant','tenant@example.test','tenant',$1,NOW(),0,NULL,'[]');`,
    [oldHash],
  );
  await client.query('INSERT INTO auth_sessions(id,user_id) VALUES(1,3),(2,5)');
});
after(async () => {
  client?.release();
  await pool.end();
});

test('replaces an existing admin email/password while preserving identity and MFA and revoking sessions', async () => {
  const result = await updateAdmin(db, settings);
  assert.equal(result.id, '3');
  const rows = (await client.query('SELECT * FROM users ORDER BY id')).rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].email, settings.ADMIN_EMAIL);
  assert.equal(rows[0].session_version, 5);
  assert.equal(rows[0].email_verified_at, null);
  assert.equal(rows[0].mfa_secret, 'encrypted-mfa-fixture');
  assert.deepEqual(rows[0].mfa_recovery_codes, ['hashed-recovery-fixture']);
  assert.equal(rows[1].password_hash, oldHash);
  assert.equal(
    (await verifyPassword(settings.ADMIN_PASSWORD, rows[0].password_hash)).matches,
    true,
  );
  assert.notEqual(rows[0].password_hash, settings.ADMIN_PASSWORD);
  const sessions = (await client.query('SELECT * FROM auth_sessions ORDER BY id')).rows;
  assert.ok(sessions[0].revoked_at);
  assert.equal(sessions[1].revoked_at, null);
  assert.equal(
    (await client.query('SELECT event FROM auth_events')).rows[0].event,
    'admin_credentials_changed',
  );
});

test('email collisions roll back without changing either account', async () => {
  await assert.rejects(
    updateAdmin(db, { ...settings, ADMIN_EMAIL: 'TENANT@example.test' }),
    /unavailable/,
  );
  assert.equal(
    (await client.query('SELECT password_hash FROM users WHERE id=3')).rows[0].password_hash,
    oldHash,
  );
  assert.equal((await client.query('SELECT * FROM auth_events')).rowCount, 0);
  assert.equal(
    (await client.query('SELECT * FROM auth_sessions WHERE revoked_at IS NOT NULL')).rowCount,
    0,
  );
});

test('an exact existing admin target is required and tenants cannot be promoted', async () => {
  await assert.rejects(updateAdmin(db, { ...settings, ADMIN_ID: undefined }), /exactly one target/);
  await assert.rejects(updateAdmin(db, { ...settings, ADMIN_ID: '999' }), /existing administrator/);
  await assert.rejects(updateAdmin(db, { ...settings, ADMIN_ID: '5' }), /existing administrator/);
  assert.equal((await client.query('SELECT COUNT(*) AS n FROM users')).rows[0].n, '2');
});

test('password validation and hashing failures preserve the original credentials', async () => {
  await assert.rejects(updateAdmin(db, { ...settings, ADMIN_PASSWORD: 'short' }), /15/);
  await assert.rejects(
    updateAdmin(db, settings, async () => {
      throw new Error('Synthetic hash failure');
    }),
    /Synthetic hash failure/,
  );
  assert.equal(
    (await client.query('SELECT password_hash FROM users WHERE id=3')).rows[0].password_hash,
    oldHash,
  );
  assert.equal((await client.query('SELECT * FROM auth_events')).rowCount, 0);
});

test('a composed replacement rolls back the other account deletion if credential validation fails', async () => {
  await client.query('BEGIN');
  try {
    await client.query('DELETE FROM users WHERE id=5');
    await assert.rejects(
      updateAdminInTransaction(client, {
        ...settings,
        ADMIN_EMAIL: 'tenant@example.test',
        ADMIN_PASSWORD: 'short',
      }),
      /15/,
    );
  } finally {
    await client.query('ROLLBACK');
  }
  assert.equal((await client.query('SELECT * FROM users WHERE id=5')).rowCount, 1);
  assert.equal(
    (await client.query('SELECT password_hash FROM users WHERE id=3')).rows[0].password_hash,
    oldHash,
  );
});

test('the current email can target the same account without creating a new administrator', async () => {
  const result = await updateAdmin(db, {
    ...settings,
    ADMIN_ID: undefined,
    ADMIN_CURRENT_EMAIL: 'ORIGINAL@example.test',
  });
  assert.equal(result.id, '3');
  assert.equal(
    (await client.query("SELECT COUNT(*) AS n FROM users WHERE role='admin'")).rows[0].n,
    '1',
  );
});

require('../helpers/password-breach-mock');
process.env.KALIRENT_DATABASE_ADMIN = '1';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const pool = require('../../src/config/database');
const { digest, open } = require('../../src/shared/secret-box');
const { hashPassword, verifyPassword } = require('../../src/shared/passwords');
const schema = 'kalirent_password_test_' + randomUUID().replaceAll('-', '');
const password = 'tangerine fjord lanterns 9082',
  next = 'glacier coffee velvet anchors 1138';
const network = global.fetch,
  origin = 'http://localhost:4200';
let server,
  base,
  initialHash,
  mail = [],
  sending = true;
async function connect() {
  const c = await pool.connect();
  await c.query('SET search_path=' + schema);
  return c;
}
async function query(sql, args) {
  const c = await connect();
  try {
    return await c.query(sql, args);
  } finally {
    c.release();
  }
}
const db = { query, connect };
before(async () => {
  assert(/^kalirent_password_test_[a-f0-9]{32}$/.test(schema));
  process.env.JWT_SECRET = '92'.repeat(48);
  process.env.AUTH_DATA_KEY = 'a4'.repeat(32);
  process.env.NODE_ENV = 'test';
  process.env.RESEND_API_KEY = 'synthetic-test-key';
  process.env.INVITATION_EMAIL_FROM = 'qa@example.test';
  await pool.query('CREATE SCHEMA ' + schema);
  await query(`CREATE TABLE users(id BIGSERIAL PRIMARY KEY,public_id UUID NOT NULL DEFAULT gen_random_uuid(),full_name TEXT,email TEXT UNIQUE,password_hash TEXT,phone_number TEXT,role TEXT,
    is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',owner_verification_status TEXT DEFAULT 'not_required',session_version INTEGER DEFAULT 0,password_changed_at TIMESTAMPTZ,
    profile_image TEXT,owner_onboarding_required BOOLEAN DEFAULT FALSE,owner_application_status TEXT,onboarding_profile JSONB,email_verified_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE password_resets(id BIGSERIAL PRIMARY KEY,user_id BIGINT REFERENCES users(id),token_hash TEXT UNIQUE,otp_hash TEXT,attempts INTEGER DEFAULT 0,expires_at TIMESTAMPTZ,verified_at TIMESTAMPTZ,used_at TIMESTAMPTZ);`);
  await query(fs.readFileSync('database/migrations/20261109-auth-security.sql', 'utf8'));
  await query(fs.readFileSync('database/migrations/20261120-login-passkeys.sql','utf8'));
  require.cache[require.resolve('../../src/config/database')].exports = db;
  const provider = require.resolve('../../src/features/invitations/invitation-mail');
  require(provider);
  require.cache[provider].exports = { ...require(provider), mailConfigured: () => true };
  global.fetch = async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      mail.push(JSON.parse(options.body));
      return { ok: sending };
    }
    return network(url, options);
  };
  initialHash = await hashPassword(password);
  const app = require('../../src/app');
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  await query('TRUNCATE auth_mail_outbox,auth_rate_limits,users RESTART IDENTITY CASCADE');
  await query(
    `INSERT INTO users(id,full_name,email,password_hash,role,owner_verification_status) VALUES
    (1,'Tenant','tenant@example.test',$1,'tenant','not_required'),(2,'Admin','admin@example.test',$1,'admin','not_required'),(3,'Owner','owner@example.test',$1,'owner','approved')`,
    [initialHash],
  );
  mail = [];
  sending = true;
});
after(async () => {
  global.fetch = network;
  if (server) await new Promise((resolve) => server.close(resolve));
  assert(/^kalirent_password_test_[a-f0-9]{32}$/.test(schema));
  await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
  await pool.end();
});
async function request(route, body = {}, token, method = 'POST', extra = {}) {
  const r = await network(base + '/api/' + route, {
    method,
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'X-KALIrent-Session': '1',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...extra,
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}
async function login(role = 'tenant') {
  const r = await request('auth/login', { email: role + '@example.test', password });
  if (role !== 'admin') return r;
  const code = require('../../src/features/auth/totp').code(
    r.body.setup.secret,
    Math.floor(Date.now() / 30000),
  );
  return request('auth/mfa/verify', { challenge: r.body.challenge, code });
}
const begin = (token) =>
  request(
    'auth/password-change/request',
    { currentPassword: password, password: next, email: 'untrusted@example.test' },
    token,
  );
const confirm = (token, challenge, code) =>
  request('auth/password-change/confirm', { challenge, code }, token);
async function latestCode() {
  const row = (
    await query(
      "SELECT id,payload FROM auth_mail_outbox WHERE kind='password-change' ORDER BY created_at DESC LIMIT 1",
    )
  ).rows[0];
  return JSON.parse(open(row.payload, 'auth-mail:' + row.id).toString()).code;
}
async function unchanged(id = 1) {
  assert.equal(
    (await query('SELECT password_hash FROM users WHERE id=$1', [id])).rows[0].password_hash,
    initialHash,
  );
}

for (const role of ['tenant', 'owner', 'admin'])
  test(
    role +
      ': password changes require current password and email OTP, preserve MFA and revoke every session',
    async () => {
      const signed = await login(role),
        token = signed.body.accessToken,
        id = role === 'admin' ? 2 : role === 'owner' ? 3 : 1;
      const oldMfa = (await query('SELECT mfa_secret FROM users WHERE id=$1', [id])).rows[0]
        .mfa_secret;
      const wrong = await request(
        'auth/password-change/request',
        { currentPassword: 'incorrect', password: next },
        token,
      );
      assert.equal(wrong.status, 403);
      assert.equal(wrong.body.code, 'CURRENT_PASSWORD_INVALID');
      assert.equal(
        (
          await query(
            "SELECT COUNT(*)::int AS n FROM auth_challenges WHERE purpose='password-change'",
          )
        ).rows[0].n,
        0,
      );
      const started = await begin(token);
      assert.equal(started.status, 202, JSON.stringify(started.body));
      assert.equal(started.body.challenge.length, 43);
      assert.match(started.body.maskedEmail, /\*\*\*@example\.test$/);
      assert(!started.body.password && !started.body.code);
      await unchanged(id);
      const record = (await query("SELECT * FROM auth_challenges WHERE purpose='password-change'"))
        .rows[0];
      assert.equal(record.token_hash, digest(started.body.challenge));
      assert(!record.secret.includes(next));
      assert(!record.secret.includes('$argon2'));
      assert(new Date(record.expires_at).getTime() - Date.now() <= 5 * 60000);
      await require('../../src/features/auth/auth-mail').deliver(db);
      assert.deepEqual(mail[0].to, [role + '@example.test']);
      const value = mail[0].text.match(/code is (\d{6})/)[1];
      const incorrect = value === '000000' ? '999999' : '000000';
      assert.equal((await confirm(token, started.body.challenge, incorrect)).status, 400);
      await unchanged(id);
      assert.equal((await request('auth/me', {}, token, 'GET')).status, 200);
      assert.equal((await confirm(token, started.body.challenge, value)).status, 200);
      const changed = (await query('SELECT password_hash,mfa_secret FROM users WHERE id=$1', [id]))
        .rows[0];
      assert((await verifyPassword(next, changed.password_hash)).matches);
      assert.equal(changed.mfa_secret, oldMfa);
      assert.equal((await request('auth/me', {}, token, 'GET')).status, 401);
      assert.equal((await confirm(token, started.body.challenge, value)).status, 401);
      assert.equal(
        (
          await query(
            'SELECT COUNT(*)::int AS n FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL',
            [id],
          )
        ).rows[0].n,
        0,
      );
      assert.equal(
        (await query('SELECT secret FROM auth_challenges WHERE token_hash=$1', [record.token_hash]))
          .rows[0].secret,
        null,
      );
    },
  );

test('codes expire after five minutes and are not sent after expiry', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  await query(
    "UPDATE auth_challenges SET expires_at=NOW()-INTERVAL '1 second' WHERE token_hash=$1",
    [digest(started.body.challenge)],
  );
  assert.equal(
    (await confirm(token, started.body.challenge, value)).body.code,
    'PASSWORD_CHANGE_EXPIRED',
  );
  assert.equal(
    (await request('auth/password-change/resend', { challenge: started.body.challenge }, token))
      .status,
    400,
  );
  await require('../../src/features/auth/auth-mail').deliver(db);
  assert.equal(mail.length, 0);
  await unchanged();
});

test('five incorrect codes exhaust the request without altering the password', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  const bad = value === '000000' ? '999999' : '000000';
  for (let n = 4; n >= 0; n--) {
    const result = await confirm(token, started.body.challenge, bad);
    assert.equal(result.status, 400);
    assert.equal(result.body.attemptsRemaining, n);
  }
  assert.equal((await confirm(token, started.body.challenge, value)).status, 400);
  const row = (
    await query('SELECT attempts,used_at,secret FROM auth_challenges WHERE token_hash=$1', [
      digest(started.body.challenge),
    ])
  ).rows[0];
  assert.equal(row.attempts, 5);
  assert(row.used_at);
  assert.equal(row.secret, null);
  await unchanged();
});

test('resend enforces cooldown, invalidates older codes and preserves the attempt budget', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    oldCode = await latestCode();
  assert.equal(
    (await confirm(token, started.body.challenge, oldCode === '000000' ? '999999' : '000000')).body
      .attemptsRemaining,
    4,
  );
  const denied = await request(
    'auth/password-change/resend',
    { challenge: started.body.challenge },
    token,
  );
  assert.equal(denied.status, 429);
  assert(Number(denied.headers.get('retry-after')) > 0);
  assert.equal((await begin(token)).status, 429);
  await query(
    "UPDATE auth_rate_limits SET expires_at=NOW()-INTERVAL '1 second' WHERE key LIKE 'password-change-cooldown:%'",
  );
  const resent = await request(
    'auth/password-change/resend',
    { challenge: started.body.challenge },
    token,
  );
  assert.equal(resent.status, 202);
  const freshCode = await latestCode();
  assert.notEqual(freshCode, oldCode);
  assert.equal(
    (
      await query('SELECT attempts FROM auth_challenges WHERE token_hash=$1', [
        digest(started.body.challenge),
      ])
    ).rows[0].attempts,
    1,
  );
  // Old queued deliveries are skipped instead of emailing an invalid code.
  await require('../../src/features/auth/auth-mail').deliver(db);
  assert.equal(mail.length, 0);
  await require('../../src/features/auth/auth-mail').deliver(db);
  assert.equal(mail.length, 1);
  assert.equal((await confirm(token, started.body.challenge, oldCode)).status, 400);
  assert.equal((await confirm(token, started.body.challenge, freshCode)).status, 200);
});

test('requests cannot be used by another account/session or as login or recovery challenges', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  const other = (await login('owner')).body.accessToken,
    anotherSession = (await login()).body.accessToken;
  assert.equal((await confirm(other, started.body.challenge, value)).status, 400);
  assert.equal((await confirm(anotherSession, started.body.challenge, value)).status, 400);
  assert.equal((await confirm(undefined, started.body.challenge, value)).status, 401);
  assert.equal(
    (await request('auth/mfa/verify', { challenge: started.body.challenge, code: value })).status,
    400,
  );
  assert.equal(
    (await request('auth/verify-reset-code', { challenge: started.body.challenge, code: value }))
      .status,
    400,
  );
  const blocked = await request(
    'users/' + (await query('SELECT public_id FROM users WHERE id=1')).rows[0].public_id,
    { currentPassword: password, password: next },
    token,
    'PUT',
  );
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'PASSWORD_CHANGE_OTP_REQUIRED');
  assert.equal(
    (
      await request(
        'auth/password-change/confirm',
        { challenge: started.body.challenge, code: value },
        token,
        'POST',
        { Origin: 'https://untrusted.example' },
      )
    ).status,
    403,
  );
  await unchanged();
});

test('cancellation clears the pending secret and invalidates the code without changing credentials', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  assert.equal(
    (await request('auth/password-change/cancel', { challenge: started.body.challenge }, token))
      .status,
    204,
  );
  assert.equal(
    (await request('auth/password-change/cancel', { challenge: started.body.challenge }, token))
      .status,
    204,
  );
  assert.equal((await confirm(token, started.body.challenge, value)).status, 400);
  await require('../../src/features/auth/auth-mail').deliver(db);
  assert.equal(mail.length, 0);
  await unchanged();
});

test('concurrent confirmations consume the code once and produce only one password change audit event', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  const results = await Promise.all([
    confirm(token, started.body.challenge, value),
    confirm(token, started.body.challenge, value),
  ]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert(results.every((r) => [200, 400, 401].includes(r.status)));
  assert.equal(
    (await query("SELECT COUNT(*)::int AS n FROM auth_events WHERE event='password_changed'"))
      .rows[0].n,
    1,
  );
});

test('mail failures retry safely and never change the account password', async () => {
  const token = (await login()).body.accessToken;
  await begin(token);
  sending = false;
  await require('../../src/features/auth/auth-mail').deliver(db);
  await unchanged();
  assert.equal(
    (await query("SELECT delivered_at FROM auth_mail_outbox WHERE kind='password-change'")).rows[0]
      .delivered_at,
    null,
  );
  sending = true;
  await query("UPDATE auth_mail_outbox SET available_at=NOW()-INTERVAL '1 second'");
  await require('../../src/features/auth/auth-mail').deliver(db);
  await unchanged();
  assert(
    (await query("SELECT delivered_at FROM auth_mail_outbox WHERE kind='password-change'")).rows[0]
      .delivered_at,
  );
});

test('owner onboarding restrictions still allow account security without allowing rental access', async () => {
  await query(
    "UPDATE users SET owner_verification_status='pending',owner_onboarding_required=TRUE WHERE id=3",
  );
  const token = (await login('owner')).body.accessToken;
  assert.equal((await begin(token)).status, 202);
  assert.equal(
    (await request('rooms/mine', {}, token, 'GET')).body.code,
    'OWNER_ONBOARDING_REQUIRED',
  );
});

test('email changes invalidate a pending request and the OTP cannot authorize a different password', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  await query("UPDATE users SET email='updated@example.test' WHERE id=1");
  assert.equal((await confirm(token, started.body.challenge, value)).status, 400);
  await unchanged();
  await query("UPDATE users SET email='tenant@example.test' WHERE id=1");
  const accepted = await request(
    'auth/password-change/confirm',
    { challenge: started.body.challenge, code: value, password: 'untrusted replacement password' },
    token,
  );
  assert.equal(accepted.status, 200);
  const stored = (await query('SELECT password_hash FROM users WHERE id=1')).rows[0].password_hash;
  assert((await verifyPassword(next, stored)).matches);
  assert(!(await verifyPassword('untrusted replacement password', stored)).matches);
});

test('simultaneous guesses cannot exceed the five-attempt limit', async () => {
  const token = (await login()).body.accessToken,
    started = await begin(token),
    value = await latestCode();
  const bad = value === '000000' ? '999999' : '000000';
  const results = await Promise.all(
    Array.from({ length: 7 }, () => confirm(token, started.body.challenge, bad)),
  );
  assert(results.every((result) => result.status === 400));
  const row = (
    await query('SELECT attempts,used_at,secret FROM auth_challenges WHERE token_hash=$1', [
      digest(started.body.challenge),
    ])
  ).rows[0];
  assert.equal(row.attempts, 5);
  assert(row.used_at);
  assert.equal(row.secret, null);
  await unchanged();
});

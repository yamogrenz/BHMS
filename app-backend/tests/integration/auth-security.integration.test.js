require('../helpers/password-breach-mock');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const { digest, open } = require('../../src/shared/secret-box');
const { hashPassword, verifyPassword } = require('../../src/shared/passwords');
const browserOrigin = 'http://localhost:4200';
const actualFetch = global.fetch;
let client,
  server,
  base,
  passwordHash,
  mail = [];
const password = 'tangerine fjord lanterns 9082';
before(async () => {
  process.env.JWT_SECRET = '91'.repeat(48);
  process.env.AUTH_DATA_KEY = 'a3'.repeat(32);
  process.env.BACKUP_ENCRYPTION_KEY = 'b4'.repeat(32);
  process.env.NODE_ENV = 'test';
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGSERIAL PRIMARY KEY,full_name TEXT,email TEXT UNIQUE,password_hash TEXT,phone_number TEXT,role TEXT,
    is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',owner_verification_status TEXT DEFAULT 'not_required',
    session_version INTEGER DEFAULT 0,password_changed_at TIMESTAMPTZ,profile_image TEXT,owner_onboarding_required BOOLEAN DEFAULT FALSE,
    owner_application_status TEXT,onboarding_profile JSONB DEFAULT '{}'::jsonb,email_verified_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE password_resets(id BIGSERIAL PRIMARY KEY,user_id BIGINT,token_hash TEXT UNIQUE,otp_hash TEXT,
      attempts INTEGER DEFAULT 0,expires_at TIMESTAMPTZ,verified_at TIMESTAMPTZ,used_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());`);
  const migration = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/20261109-auth-security.sql'),
      'utf8',
    )
    .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS');
  await client.query(migration);
  await client.query(fs.readFileSync(require('node:path').join(__dirname, '../../database/migrations/20261120-login-passkeys.sql'),'utf8').replaceAll('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'));
  await require('../helpers/legal-fixture').install(client);
  // This fixture shares connection-local temporary tables. Serialize requests
  // explicitly instead of relying on pg's deprecated concurrent Client.query queue.
  let pendingQuery = Promise.resolve();
  const query = (...args) => {
    const result = pendingQuery.then(() => client.query(...args));
    pendingQuery = result.catch(() => {});
    return result;
  };
  const db = { query, connect: async () => ({ query, release() {} }) };
  require.cache[require.resolve('../../src/config/database')].exports = db;
  const mailPath = require.resolve('../../src/features/invitations/invitation-mail');
  require(mailPath);
  require.cache[mailPath].exports = { ...require(mailPath), mailConfigured: () => true };
  global.fetch = async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      mail.push(JSON.parse(options.body));
      return { ok: true };
    }
    return actualFetch(url, options);
  };
  passwordHash = await hashPassword(password);
  const app = require('../../src/app');
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  await client.query(
    'TRUNCATE auth_sessions,auth_rate_limits,auth_events,auth_challenges,auth_registrations,auth_mail_outbox,password_resets,users RESTART IDENTITY CASCADE',
  );
  await client.query(
    `INSERT INTO users(id,full_name,email,password_hash,role) VALUES
    (1,'Tenant One','tenant@example.test',$1,'tenant'),(2,'Administrator','admin@example.test',$1,'admin'),(3,'Property Owner','owner@example.test',$1,'owner')`,
    [passwordHash],
  );
  await client.query("SELECT setval(pg_get_serial_sequence('users','id'),3)");
  mail = [];
});
after(async () => {
  global.fetch = actualFetch;
  if (server) await new Promise((r) => server.close(r));
  client?.release(true);
  await pool.end();
});
async function request(endpoint, body = {}, options = {}) {
  ({route:endpoint,body}=await require('../helpers/public-user-fixture').requestReferences(client,endpoint,body));
  if(endpoint==='auth/signup'||endpoint==='auth/owner-onboarding/register')body={legal:require('../helpers/legal-fixture').acknowledgment(),...body};
  const r = await actualFetch(base + '/api/' + endpoint, {
    method: options.method || 'POST',
    headers: {
      Origin: browserOrigin,
      'Content-Type': 'application/json',
      'X-KALIrent-Session': '1',
      ...options.headers,
    },
    body: options.method === 'GET' ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}
const bearer = (token) => ({ Authorization: 'Bearer ' + token });
const login = (email = 'tenant@example.test') => request('auth/login', { email, password });
const cookie = (result) => result.headers.get('set-cookie').split(';')[0];
const count = async (table) =>
  (await client.query('SELECT count(*)::int AS n FROM ' + table)).rows[0].n;

test('registration requires both current legal choices before queuing email or creating an account', async () => {
  const legal=require('../helpers/legal-fixture').acknowledgment();
  for(const endpoint of ['auth/signup','auth/owner-onboarding/register']){
    for(const value of [null,{...legal,privacyAcknowledged:false},{...legal,termsAccepted:false},{...legal,privacyNoticeVersion:'old'},{...legal,termsVersion:'old'}]){
      const result=await request(endpoint,{email:'legal@example.test',fullName:'Legal Example',phoneNumber:'09123456789',password,role:'tenant',legal:value});
      assert.equal(result.status,value&&(value.privacyNoticeVersion==='old'||value.termsVersion==='old')?409:400);
    }
  }
  assert.equal(await count('users'),3);assert.equal(await count('auth_registrations'),0);assert.equal(await count('auth_mail_outbox'),0);assert.equal(await count('account_legal_acknowledgments'),0);
});

test('verified registration records the reviewed versions and server time once',async()=>{
  const legal={...require('../helpers/legal-fixture').acknowledgment(),acknowledgedAt:'1999-01-01',source:'account_settings',userId:1};
  const start=Date.now();
  const pending=await request('auth/signup',{email:'legal@example.test',fullName:'Legal Example',phoneNumber:'09123456789',password,role:'tenant',legal});
  assert.equal(pending.status,202);
  const verified=await require('../helpers/auth-fixture').registration(client,pending.body,body=>request('auth/verify-registration',body));
  assert.equal(verified.status,201);
  const rows=(await client.query('SELECT * FROM account_legal_acknowledgments ORDER BY document_kind')).rows;
  assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.document_kind),['privacy_notice','terms_of_use']);
  for(const row of rows){assert.equal(String(row.user_id),String(verified.body.user.id));assert.equal(row.source,'registration');assert.equal(row.document_version,legal.termsVersion);assert(new Date(row.acknowledged_at).getTime()>=start-1000);}
});

test('legal settings are authenticated, scoped to the session and idempotent for all dashboard roles',async()=>{
  assert.equal((await request('legal/acknowledgments',undefined,{method:'GET'})).status,401);
  for(const role of ['tenant','owner','admin']){
    const signed=await signedIn(role);const headers=bearer(signed.body.accessToken);
    const original=await request('legal/acknowledgments',undefined,{method:'GET',headers});
    assert.equal(original.status,200);assert.deepEqual(original.body,[]);
    assert.equal((await request('legal/acknowledgments',{legal:null},{headers})).status,400);
    const legal=require('../helpers/legal-fixture').acknowledgment();
    const saved=await request('legal/acknowledgments',{legal,userId:999,acknowledgedAt:'1999-01-01'},{headers});
    assert.equal(saved.status,200);assert.equal(saved.headers.get('cache-control'),'no-store');assert.equal(saved.body.length,2);
    const repeated=await request('legal/acknowledgments',{legal},{headers});assert.deepEqual(repeated.body,saved.body);
  }
  assert.equal(await count('account_legal_acknowledgments'),6);
  await client.query('UPDATE users SET owner_onboarding_required=TRUE WHERE id=3');
  const signed=await login('owner@example.test');
  assert.equal((await request('legal/acknowledgments',undefined,{method:'GET',headers:bearer(signed.body.accessToken)})).status,200);
});

async function signedIn(role) {
  const signed = await login(
    role === 'admin'
      ? 'admin@example.test'
      : role === 'owner'
        ? 'owner@example.test'
        : 'tenant@example.test',
  );
  if (role !== 'admin') return signed;
  const totp = require('../../src/features/auth/totp');
  return request('auth/mfa/verify', {
    challenge: signed.body.challenge,
    code: totp.code(signed.body.setup.secret, Math.floor(Date.now() / 30000)),
  });
}

for (const role of ['tenant', 'owner', 'admin']) {
  test(`${role}: renews short tokens without extending inactivity; reports explicit activity`, async () => {
    const signed = await signedIn(role);
    assert.equal(signed.status, 200);
    const c = jwt.decode(signed.body.accessToken),
      sid = c.sid;
    assert.equal(c.idle_seconds, role === 'admin' ? 900 : 1800);
    const lifetime = c.session_exp - c.iat;
    const maximum = role === 'admin' ? 14400 : 28800;
    assert(
      lifetime <= maximum && lifetime >= maximum - 10,
      'session lifetime respects role policy',
    );
    await client.query(
      "UPDATE auth_sessions SET last_seen_at=NOW()-INTERVAL '5 minutes' WHERE id=$1",
      [sid],
    );
    const before = (await client.query('SELECT * FROM auth_sessions WHERE id=$1', [sid])).rows[0];
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await request('auth/me', {}, { method: 'GET', headers: bearer(signed.body.accessToken) }))
          .status,
        200,
      );
    const refresh = await request('auth/session', {}, { headers: { Cookie: cookie(signed) } });
    assert.equal(refresh.status, 200);
    assert.equal(jwt.decode(refresh.body.accessToken).sid, sid);
    const polled = (await client.query('SELECT * FROM auth_sessions WHERE id=$1', [sid])).rows[0];
    assert.equal(polled.last_seen_at.getTime(), before.last_seen_at.getTime());
    const active = await request('auth/activity', {}, { headers: { Cookie: cookie(signed) } });
    assert.equal(active.status, 200);
    const after = (await client.query('SELECT * FROM auth_sessions WHERE id=$1', [sid])).rows[0];
    assert(after.last_seen_at > before.last_seen_at);
    assert.equal(after.expires_at.getTime(), before.expires_at.getTime());
  });
  test(`${role}: idle expiry revokes cookie and cannot be revived by activity or page reload`, async () => {
    const signed = await signedIn(role),
      sid = jwt.decode(signed.body.accessToken).sid;
    await client.query(
      "UPDATE auth_sessions SET last_seen_at=NOW()-($2::int * INTERVAL '1 minute') WHERE id=$1",
      [sid, role === 'admin' ? 16 : 31],
    );
    assert.equal(
      (await request('auth/me', {}, { method: 'GET', headers: bearer(signed.body.accessToken) }))
        .status,
      401,
    );
    const expired = await request('auth/session', {}, { headers: { Cookie: cookie(signed) } });
    assert.equal(expired.status, 401);
    assert.match(expired.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
    assert(
      (await client.query('SELECT revoked_at FROM auth_sessions WHERE id=$1', [sid])).rows[0]
        .revoked_at,
    );
    assert.equal(
      (await request('auth/activity', {}, { headers: { Cookie: cookie(signed) } })).status,
      401,
    );
  });
  test(`${role}: absolute limit holds even with fresh activity and an older eight-hour cookie`, async () => {
    const signed = await signedIn(role),
      sid = jwt.decode(signed.body.accessToken).sid;
    await client.query(
      "UPDATE auth_sessions SET created_at=NOW()-($2::int * INTERVAL '1 hour'),last_seen_at=NOW(),expires_at=NOW()+INTERVAL '8 hours' WHERE id=$1",
      [sid, role === 'admin' ? 5 : 9],
    );
    assert.equal(
      (await request('auth/activity', {}, { headers: { Cookie: cookie(signed) } })).status,
      401,
    );
    assert.equal(
      (await request('auth/session', {}, { headers: { Cookie: cookie(signed) } })).status,
      401,
    );
    assert.equal(
      (await request('auth/me', {}, { method: 'GET', headers: bearer(signed.body.accessToken) }))
        .status,
      401,
    );
  });
}
test('activity endpoint requires an allowed origin and custom header', async () => {
  const signed = await login();
  for (const headers of [
    { Cookie: cookie(signed), Origin: 'https://attacker.example' },
    { Cookie: cookie(signed), 'X-KALIrent-Session': '' },
  ])
    assert.equal((await request('auth/activity', {}, { headers })).status, 403);
});

test('short access tokens depend on live sessions; logout, expiry and logout-all revoke access', async () => {
  const first = await login();
  assert.equal(first.status, 200);
  assert.match(first.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(first.headers.get('set-cookie'), /SameSite=Lax/i);
  assert(!JSON.stringify(first.body).includes('password_hash'));
  const claims = jwt.verify(first.body.accessToken, process.env.JWT_SECRET, {
    issuer: 'kalirent',
    audience: 'kalirent-api',
  });
  assert.equal(claims.exp - claims.iat, 900);
  assert(claims.sid);
  const opts = { headers: bearer(first.body.accessToken), method: 'GET' };
  assert.equal((await request('auth/me', {}, opts)).status, 200);
  assert.equal(
    (await request('auth/session', {}, { headers: { Cookie: cookie(first) } })).status,
    200,
  );
  assert.equal(
    (await request('auth/logout', {}, { headers: { Cookie: cookie(first) } })).status,
    204,
  );
  assert.equal((await request('auth/me', {}, opts)).status, 401);
  assert.equal(
    (await request('auth/session', {}, { headers: { Cookie: cookie(first) } })).status,
    401,
  );
  const second = await login(),
    third = await login();
  await client.query(
    "UPDATE auth_sessions SET last_seen_at=NOW()-INTERVAL '31 minutes' WHERE id=$1",
    [jwt.decode(second.body.accessToken).sid],
  );
  assert.equal(
    (await request('auth/me', {}, { headers: bearer(second.body.accessToken), method: 'GET' }))
      .status,
    401,
  );
  assert.equal(
    (await request('auth/logout-all', {}, { headers: bearer(third.body.accessToken) })).status,
    204,
  );
  assert.equal(
    (await request('auth/me', {}, { headers: bearer(third.body.accessToken), method: 'GET' }))
      .status,
    401,
  );
});

test('cookie authentication rejects cross-site and missing-header requests and legacy tokens', async () => {
  const first = await login();
  for (const headers of [
    { Origin: 'https://attacker.example', Cookie: cookie(first) },
    { 'X-KALIrent-Session': '', Cookie: cookie(first) },
  ])
    assert.equal((await request('auth/session', {}, { headers })).status, 403);
  const legacy = jwt.sign({ sub: 1, role: 'tenant', ver: 0 }, process.env.JWT_SECRET);
  assert.equal(
    (await request('auth/me', {}, { headers: bearer(legacy), method: 'GET' })).status,
    401,
  );
});

for (const role of ['tenant', 'owner', 'admin']) {
  test(`${role} security actions reject incorrect current passwords without changing credentials or ending the session`, async () => {
    if (role === 'owner') await client.query("UPDATE users SET owner_verification_status='approved' WHERE id=3");
    const signed = await signedIn(role);
    const id = role === 'admin' ? 2 : role === 'owner' ? 3 : 1;
    const headers = bearer(signed.body.accessToken);
    const challengesBefore = await count('auth_challenges');
    const before = (await client.query('SELECT password_hash,mfa_secret FROM users WHERE id=$1', [id])).rows[0];
    for (const currentPassword of [undefined, 'incorrect']) {
      const change = await request('users/' + id, { currentPassword, password: 'glacier coffee velvet anchors 1138' }, { method: 'PUT', headers });
      assert.equal(change.status, 403);
      assert.equal(change.body.code, 'CURRENT_PASSWORD_INVALID');
      const setup = await request('auth/step-up/request', { currentPassword,action:'authenticator-setup' }, { headers });
      assert.equal(setup.status, 403);
      assert.equal(setup.body.code, 'CURRENT_PASSWORD_INVALID');
      assert(!setup.body.setup && !setup.body.challenge);
    }
    assert.equal(await count('auth_challenges'), challengesBefore);
    assert.deepEqual((await client.query('SELECT password_hash,mfa_secret FROM users WHERE id=$1', [id])).rows[0], before);
    assert.equal((await request('auth/me', {}, { method: 'GET', headers })).status, 200);
    const grant = await identityGrant(signed, 'authenticator-setup');
    const allowed = await request('auth/mfa/setup', { grant }, { headers });
    assert.equal(allowed.status, role === 'admin' ? 409 : 200);
    if (role !== 'admin') { assert(allowed.body.setup.secret); assert(allowed.body.challenge); }
  });
}

test('password updates require the current password and invalidate every prior session', async () => {
  const signed = await login();
  const options = { method: 'PUT', headers: bearer(signed.body.accessToken) };
  const next = 'glacier coffee velvet anchors 1138';
  for (const currentPassword of [undefined, 'incorrect'])
    assert.equal(
      (await request('users/1', { password: next, currentPassword }, options)).status,
      403,
    );
  assert.equal(
    (await request('users/1', { password: next, currentPassword: password }, options)).status,
    409,
  );
  const started = await request('auth/password-change/request', { password: next, currentPassword: password }, { headers: options.headers });
  assert.equal(started.status, 202);
  await require('../../src/features/auth/auth-mail').deliver(require('../../src/config/database'));
  const code = mail[0].text.match(/code is (\d{6})/)[1];
  assert.equal((await request('auth/password-change/confirm', { challenge: started.body.challenge, code }, { headers: options.headers })).status, 200);
  assert.equal(
    (await request('auth/me', {}, { headers: options.headers, method: 'GET' })).status,
    401,
  );
  assert.equal(
    (await request('auth/session', {}, { headers: { Cookie: cookie(signed) } })).status,
    401,
  );
  assert(
    (
      await verifyPassword(
        next,
        (await client.query('SELECT password_hash FROM users WHERE id=1')).rows[0].password_hash,
      )
    ).matches,
  );
});

test('admin sign-in requires MFA, encrypts secrets, prevents replay and consumes recovery codes once', async () => {
  const totp = require('../../src/features/auth/totp');
  const enrollment = await login('admin@example.test');
  assert.equal(enrollment.status, 200);
  assert(enrollment.body.mfaRequired);
  assert(!enrollment.body.accessToken);
  const older = await login('admin@example.test');
  const enrolled = await request('auth/mfa/verify', {
    challenge: enrollment.body.challenge,
    code: totp.code(enrollment.body.setup.secret, Math.floor(Date.now() / 30000)),
  });
  assert.equal(enrolled.status, 200);
  assert.equal(enrolled.body.recoveryCodes.length, 10);
  assert.equal(enrolled.body.user.mfa_enabled,true);
  assert.equal(enrolled.body.user.mfa_secret,undefined);
  const current=await request('auth/me',undefined,{method:'GET',headers:bearer(enrolled.body.accessToken)});
  assert.equal(current.body.user.mfa_enabled,true);assert.equal(current.body.user.mfa_secret,undefined);
  assert.notEqual(
    (await client.query('SELECT mfa_secret FROM users WHERE id=2')).rows[0].mfa_secret,
    enrollment.body.setup.secret,
  );
  assert.equal(
    (
      await request('auth/mfa/verify', {
        challenge: older.body.challenge,
        code: totp.code(older.body.setup.secret, Math.floor(Date.now() / 30000)),
      })
    ).status,
    400,
  );
  assert.equal(
    (await request('auth/mfa/verify', { challenge: enrollment.body.challenge, code: '000000' }))
      .status,
    400,
  );
  const attempt = await login('admin@example.test');
  assert(!attempt.body.setup);
  assert(!attempt.body.accessToken);
  // The code used at enrollment cannot authenticate another session in the same time step.
  assert.equal(
    (
      await request('auth/mfa/verify', {
        challenge: attempt.body.challenge,
        code: totp.code(enrollment.body.setup.secret, Math.floor(Date.now() / 30000)),
      })
    ).status,
    400,
  );
  const recovered = await request('auth/mfa/verify', {
    challenge: attempt.body.challenge,
    code: enrolled.body.recoveryCodes[0],
  });
  assert.equal(recovered.status, 200);
  const again = await login('admin@example.test');
  assert.equal(
    (
      await request('auth/mfa/verify', {
        challenge: again.body.challenge,
        code: enrolled.body.recoveryCodes[0],
      })
    ).status,
    400,
  );
});

test('registration has the same public response for existing emails and creates accounts only after a single-use code', async () => {
  const form = (email) => ({
    email,
    fullName: 'Sample Person',
    phoneNumber: '09123456789',
    password,
    role: 'tenant',
  });
  const existing = await request('auth/signup', form('tenant@example.test'));
  const fresh = await request('auth/signup', form('new@example.test'));
  assert.equal(existing.status, 202);
  assert.equal(fresh.status, 202);
  assert.equal(existing.body.message, fresh.body.message);
  assert.equal(await count('users'), 3);
  assert.equal(await count('auth_mail_outbox'), 2);
  const pending = (
    await client.query('SELECT * FROM auth_registrations WHERE token_hash=$1', [
      digest(fresh.body.challenge),
    ])
  ).rows[0];
  assert(!pending.payload.includes('Sample Person'));
  assert(!pending.payload.includes(password));
  const outbox = (
    await client.query(
      "SELECT * FROM auth_mail_outbox WHERE kind='registration' ORDER BY created_at DESC",
    )
  ).rows;
  const message = outbox
    .map((row) => JSON.parse(open(row.payload, 'auth-mail:' + row.id)))
    .find((row) => row.email === 'new@example.test');
  assert.equal(
    (
      await request('auth/verify-registration', {
        challenge: fresh.body.challenge,
        code: message.code,
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await request('auth/verify-registration', {
        challenge: fresh.body.challenge,
        code: message.code,
      })
    ).status,
    400,
  );
  assert.equal(await count('users'), 4);
});

test('password reset queues indistinguishable work, then requires a one-time OTP and preserves MFA', async () => {
  await client.query("UPDATE users SET mfa_secret='encrypted-factor-fixture' WHERE id=1");
  const one = await request('auth/forgot-password', { email: 'tenant@example.test' }),
    two = await request('auth/forgot-password', { email: 'missing@example.test' });
  assert.equal(one.status, 202);
  assert.equal(two.status, 202);
  assert.equal(one.body.message, two.body.message);
  assert.equal(await count('auth_mail_outbox'), 2);
  assert.equal(await count('password_resets'), 0);
  assert.equal(mail.length, 0);
  await require('../../src/features/auth/auth-mail').deliver(require('../../src/config/database'));
  const code = mail[0].text.match(/code is (\d{6})/)[1];
  assert.equal(
    (await request('auth/reset-password', { token: one.body.challenge, password })).status,
    400,
  );
  const verified = await request('auth/verify-reset-code', { challenge: one.body.challenge, code });
  assert.equal(verified.status, 200);
  assert.equal(
    (await request('auth/verify-reset-code', { challenge: one.body.challenge, code })).status,
    400,
  );
  assert.equal(
    (
      await request('auth/reset-password', {
        token: verified.body.token,
        password: 'velvet orbit pine lantern 1911',
      })
    ).status,
    200,
  );
  assert.equal(
    (await request('auth/reset-password', { token: verified.body.token, password })).status,
    400,
  );
  assert.equal(
    (await client.query('SELECT mfa_secret FROM users WHERE id=1')).rows[0].mfa_secret,
    'encrypted-factor-fixture',
  );
});

test('rate counters are persistent and atomic, and login errors do not disclose accounts', async () => {
  const limit = require('../../src/shared/persistent-rate-limit');
  const results = await Promise.all(
    Array.from({ length: 12 }, () =>
      limit.consume(require('../../src/config/database'), 'test-shared', 'account', 5, 60000),
    ),
  );
  assert.equal(results.filter((r) => r.allowed).length, 5);
  delete require.cache[require.resolve('../../src/shared/persistent-rate-limit')];
  assert.equal(
    (
      await require('../../src/shared/persistent-rate-limit').consume(
        require('../../src/config/database'),
        'test-shared',
        'account',
        5,
        60000,
      )
    ).allowed,
    false,
  );
  const absent = await request('auth/login', {
    email: 'missing@example.test',
    password: 'incorrect',
  });
  const wrong = await request('auth/login', {
    email: 'tenant@example.test',
    password: 'incorrect',
  });
  assert.equal(absent.status, 401);
  assert.equal(wrong.status, 401);
  assert.deepEqual(absent.body, wrong.body);
  const events = (await client.query('SELECT * FROM auth_events')).rows;
  assert(events.length >= 2);
  assert(!JSON.stringify(events).includes('tenant@example.test'));
});

test('anonymous JSON bodies are bounded before password hashing or image processing', async () => {
  const r = await request('auth/login', {
    email: 'tenant@example.test',
    password: 'x'.repeat(17000),
  });
  assert.equal(r.status, 413);
  assert.match(r.body.message, /too large/);
});

async function identityGrant(signed,action){
 const headers=bearer(signed.body.accessToken);
 const pending=await request('auth/step-up/request',{currentPassword:password,action},{headers});
 assert.equal(pending.status,200,JSON.stringify(pending.body));
 let code;
 if(pending.body.method==='email'){
  const job=(await client.query("SELECT * FROM auth_mail_outbox WHERE kind='security-code' ORDER BY created_at DESC LIMIT 1")).rows[0];
  code=JSON.parse(open(job.payload,'auth-mail:'+job.id).toString()).code;
 }else{
  const claims=jwt.decode(signed.body.accessToken);await client.query('UPDATE users SET mfa_last_counter=-1 WHERE id=$1',[claims.sub]);
  const user=(await client.query('SELECT mfa_secret FROM users WHERE id=$1',[claims.sub])).rows[0];
  code=require('../../src/features/auth/totp').code(open(user.mfa_secret,'mfa:'+claims.sub).toString(),Math.floor(Date.now()/30000));
 }
 const verified=await request('auth/step-up/verify',{challenge:pending.body.challenge,code},{headers});
 assert.equal(verified.status,200,JSON.stringify(verified.body));return verified.body.grant;
}

test('distributed password failures require a short-lived email proof after the correct password, without locking other accounts',async()=>{
 for(let i=0;i<6;i++)assert.equal((await request('auth/login',{email:'tenant@example.test',password:'incorrect'})).status,401);
 const signed=await login();assert.equal(signed.status,200);assert.equal(signed.body.emailRequired,true);assert(!signed.body.accessToken);assert(!signed.headers.get('set-cookie'));
 const job=(await client.query("SELECT * FROM auth_mail_outbox WHERE kind='security-code' LIMIT 1")).rows[0],payload=JSON.parse(open(job.payload,'auth-mail:'+job.id));
 const wrong=payload.code==='000000'?'999999':'000000';
 assert.equal((await request('auth/login-email/verify',{challenge:signed.body.challenge,code:wrong})).status,400);
 const verified=await request('auth/login-email/verify',{challenge:signed.body.challenge,code:payload.code});assert.equal(verified.status,200);assert(verified.body.accessToken);
 assert.equal((await request('auth/login-email/verify',{challenge:signed.body.challenge,code:payload.code})).status,400);
 const other=await login('owner@example.test');assert(other.body.accessToken);assert(!other.body.emailRequired);
});
test('fresh identity proofs are session, action and origin bound, expire, and cannot be replayed',async()=>{
 const signed=await login(),headers=bearer(signed.body.accessToken),grant=await identityGrant(signed,'authenticator-setup');
 const wrongAction=await request('auth/mfa/setup',{grant},{headers});assert.equal(wrongAction.status,200);
 assert.equal((await request('auth/mfa/setup',{grant},{headers})).status,403);
 const grant2=await identityGrant(signed,'receiving:1');assert.equal((await request('auth/mfa/setup',{grant:grant2},{headers})).status,403);
 const grant3=await identityGrant(signed,'authenticator-setup'),other=await login();
 assert.equal((await request('auth/mfa/setup',{grant:grant3},{headers:bearer(other.body.accessToken)})).status,403);
 const grant4=await identityGrant(other,'authenticator-setup');
 assert.equal((await request('auth/mfa/setup',{grant:grant4},{headers:{...bearer(other.body.accessToken),Origin:'http://localhost:4300'}})).status,401);
 await client.query("UPDATE auth_proofs SET expires_at=NOW()-INTERVAL '1 second' WHERE token_hash=$1",[digest(grant4)]);
 await client.query("DELETE FROM auth_rate_limits WHERE key LIKE 'mfa-setup:%'");
 assert.equal((await request('auth/mfa/setup',{grant:grant4},{headers:bearer(other.body.accessToken)})).status,403);
});
test('email identity challenges persist failed attempts and stop after five guesses',async()=>{
 const signed=await login(),headers=bearer(signed.body.accessToken);
 const pending=await request('auth/step-up/request',{currentPassword:password,action:'authenticator-setup'},{headers});
 const job=(await client.query("SELECT * FROM auth_mail_outbox WHERE kind='security-code' LIMIT 1")).rows[0],payload=JSON.parse(open(job.payload,'auth-mail:'+job.id));
 for(let i=0;i<5;i++)assert.equal((await request('auth/step-up/verify',{challenge:pending.body.challenge,code:payload.code==='000000'?'999999':'000000'},{headers})).status,400);
 assert.equal((await request('auth/step-up/verify',{challenge:pending.body.challenge,code:payload.code},{headers})).status,400);
 assert.equal((await client.query('SELECT attempts FROM auth_proofs WHERE token_hash=$1',[digest(pending.body.challenge)])).rows[0].attempts,5);
});
test('removed passkey endpoints cannot register credentials or issue a session', async () => {
  const signed = await login(), headers = bearer(signed.body.accessToken);
  for (const [endpoint, method, authenticated] of [
    ['auth/passkeys', 'GET', true],
    ['auth/passkeys/register/options', 'POST', true],
    ['auth/passkeys/register/verify', 'POST', true],
    ['auth/passkeys/old-credential', 'DELETE', true],
    ['auth/passkeys/login/options', 'POST', false],
    ['auth/passkeys/login/verify', 'POST', false],
  ]) {
    const result = await actualFetch(base + '/api/' + endpoint, {
      method,
      headers: { Origin: browserOrigin, 'X-KALIrent-Session': '1',
        'Content-Type': 'application/json', ...(authenticated ? headers : {}) },
      ...(method !== 'GET' ? { body: '{}' } : {}),
    });
    assert.equal(result.status, 404, endpoint);
    assert.equal(result.headers.get('set-cookie'), null);
  }
  for (const action of ['passkey-add', 'passkey-remove:old-credential']) {
    assert.equal((await request('auth/step-up/request', { currentPassword: password, action }, { headers })).status, 400);
  }
  assert.equal(await count('auth_proofs'), 0);
  assert((await login()).body.accessToken);
});

test('authenticator recovery codes can verify a sensitive action once and are consumed atomically',async()=>{
 const signed=await signedIn('admin'),headers=bearer(signed.body.accessToken),code=signed.body.recoveryCodes[0];
 const pending=await request('auth/step-up/request',{currentPassword:password,action:'authenticator-setup'},{headers});
 assert.equal(pending.body.method,'authenticator');
 const verified=await request('auth/step-up/verify',{challenge:pending.body.challenge,code},{headers});assert.equal(verified.status,200);assert(verified.body.grant);
 const again=await request('auth/step-up/request',{currentPassword:password,action:'authenticator-setup'},{headers});
 assert.equal((await request('auth/step-up/verify',{challenge:again.body.challenge,code},{headers})).status,400);
});
test('enrollment proof cannot complete after the initiating settings session is revoked',async()=>{
 const signed=await login(),headers=bearer(signed.body.accessToken),grant=await identityGrant(signed,'authenticator-setup');
 const setup=await request('auth/mfa/setup',{grant},{headers});assert.equal(setup.status,200);
 await client.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE id=$1',[jwt.decode(signed.body.accessToken).sid]);
 const code=require('../../src/features/auth/totp').code(setup.body.setup.secret,Math.floor(Date.now()/30000));
 assert.equal((await request('auth/mfa/verify',{challenge:setup.body.challenge,code})).status,400);
 assert.equal((await client.query('SELECT mfa_secret FROM users WHERE id=1')).rows[0].mfa_secret,null);
});
test('security mail worker sends current codes and skips consumed challenges without sending real email',async()=>{
 const signed=await login(),headers=bearer(signed.body.accessToken);
 const pending=await request('auth/step-up/request',{currentPassword:password,action:'authenticator-setup'},{headers});
 const worker=require('../../src/features/auth/auth-mail');await worker.deliver(require('../../src/config/database'));
 assert.equal(mail.length,1);assert.match(mail[0].text,/code is [0-9]{6}/);
 const next=await request('auth/step-up/request',{currentPassword:password,action:'authenticator-setup'},{headers});
 await client.query('UPDATE auth_proofs SET used_at=NOW() WHERE token_hash=$1',[digest(next.body.challenge)]);
 await worker.deliver(require('../../src/config/database'));assert.equal(mail.length,1);
});

test('an owner completing onboarding can secure the account without gaining rental-management access',async()=>{
 await client.query("UPDATE users SET owner_onboarding_required=TRUE WHERE id=3");
 const signed=await login('owner@example.test'),headers=bearer(signed.body.accessToken),grant=await identityGrant(signed,'authenticator-setup');
 const setup=await request('auth/mfa/setup',{grant},{headers});assert.equal(setup.status,200);
 const code=require('../../src/features/auth/totp').code(setup.body.setup.secret,Math.floor(Date.now()/30000));
 const verified=await request('auth/mfa/verify',{challenge:setup.body.challenge,code},{headers});assert.equal(verified.status,200);assert.equal(verified.body.user.mfa_enabled,true);assert.deepEqual(verified.body.permissions,[]);
});

async function enabledAuthenticator(role = 'tenant') {
  const signed = await signedIn(role), headers = bearer(signed.body.accessToken);
  const grant = await identityGrant(signed, 'authenticator-setup');
  const setup = await request('auth/mfa/setup', { grant }, { headers });
  assert.equal(setup.status, 200);
  const secret = setup.body.setup.secret;
  const enabled = await request('auth/mfa/verify', {
    challenge: setup.body.challenge,
    code: require('../../src/features/auth/totp').code(secret, Math.floor(Date.now() / 30000)),
  });
  assert.equal(enabled.status, 200);
  return { signed: enabled, secret };
}

for (const role of ['owner', 'tenant']) {
  test(`${role}: turning off MFA clears its credentials, rotates sessions and queues a security notice`, async () => {
    const { signed } = await enabledAuthenticator(role), headers = bearer(signed.body.accessToken);
    const claims = jwt.decode(signed.body.accessToken);
    const pendingLogin = await login(role === 'owner' ? 'owner@example.test' : 'tenant@example.test');
    assert.equal(pendingLogin.body.mfaRequired, true);
    const unrelated = await login(role === 'owner' ? 'tenant@example.test' : 'owner@example.test');
    const grant = await identityGrant(signed, 'authenticator-disable');
    const disabled = await request('auth/mfa/disable', { grant, userId: 999 }, { headers });
    assert.equal(disabled.status, 200, JSON.stringify(disabled.body));
    assert.equal(disabled.body.user.mfa_enabled, false);
    assert(disabled.headers.get('set-cookie'));
    const current = jwt.decode(disabled.body.accessToken);
    assert.notEqual(current.sid, claims.sid);
    assert.equal(current.ver, claims.ver + 1);
    const stored = (await client.query('SELECT * FROM users WHERE id=$1', [claims.sub])).rows[0];
    assert.equal(stored.mfa_secret, null);
    assert.equal(Number(stored.mfa_last_counter), -1);
    assert.deepEqual(stored.mfa_recovery_codes, []);
    assert.equal((await request('auth/me', null, { method: 'GET', headers })).status, 401);
    assert.equal((await request('auth/session', {}, { headers: { Cookie: cookie(signed) } })).status, 401);
    assert.equal((await request('auth/me', null, { method: 'GET', headers: bearer(disabled.body.accessToken) })).status, 200);
    assert.equal((await request('auth/me', null, { method: 'GET', headers: bearer(unrelated.body.accessToken) })).status, 200);
    const sessions = (await client.query('SELECT * FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL', [claims.sub])).rows;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].id, current.sid);
    assert.equal((await request('auth/mfa/verify', { challenge: pendingLogin.body.challenge, code: signed.body.recoveryCodes[0] })).status, 400);
    assert.equal((await request('auth/mfa/disable', { grant }, { headers: bearer(disabled.body.accessToken) })).status, 409);
    const notice = (await client.query("SELECT * FROM auth_mail_outbox WHERE kind='notice'")).rows;
    assert.equal(notice.length, 1);
    assert.match(JSON.parse(open(notice[0].payload, 'auth-mail:' + notice[0].id)).subject, /authenticator was turned off/);
    assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM auth_events WHERE event='mfa_disabled'")).rows[0].n, 1);
    const nextLogin = await login(role === 'owner' ? 'owner@example.test' : 'tenant@example.test');
    assert(nextLogin.body.accessToken);
    assert(!nextLogin.body.mfaRequired);
  });
}

test('MFA removal requires a password and a current authenticator or unused recovery code', async () => {
  const { signed } = await enabledAuthenticator(), headers = bearer(signed.body.accessToken);
  assert.equal((await request('auth/step-up/request', { action: 'authenticator-disable', currentPassword: 'wrong' }, { headers })).status, 403);
  assert.equal((await request('auth/mfa/disable', { currentPassword: password, code: signed.body.recoveryCodes[0] }, { headers })).status, 403);
  const challenge = await request('auth/step-up/request', { action: 'authenticator-disable', currentPassword: password }, { headers });
  assert.equal(challenge.body.method, 'authenticator');
  const totp = require('../../src/features/auth/totp');
  const stored = (await client.query('SELECT mfa_secret FROM users WHERE id=1')).rows[0];
  const secret = open(stored.mfa_secret, 'mfa:1').toString();
  let wrong = '000000';
  while (totp.verify(secret, wrong, -1) !== null) wrong = String(Number(wrong) + 1).padStart(6, '0');
  for (let i = 0; i < 5; i++) assert.equal((await request('auth/step-up/verify', { challenge: challenge.body.challenge, code: wrong }, { headers })).status, 400);
  assert.equal((await request('auth/step-up/verify', { challenge: challenge.body.challenge, code: signed.body.recoveryCodes[0] }, { headers })).status, 400);
  assert((await client.query('SELECT mfa_secret FROM users WHERE id=1')).rows[0].mfa_secret);
});

test('an unused recovery code permits MFA removal and the account can enroll a fresh authenticator later', async () => {
  const { signed, secret: oldSecret } = await enabledAuthenticator(), headers = bearer(signed.body.accessToken);
  const pending = await request('auth/step-up/request', { action: 'authenticator-disable', currentPassword: password }, { headers });
  const verified = await request('auth/step-up/verify', { challenge: pending.body.challenge, code: signed.body.recoveryCodes[0] }, { headers });
  assert.equal(verified.status, 200);
  assert.equal((await request('auth/step-up/verify', { challenge: pending.body.challenge, code: signed.body.recoveryCodes[0] }, { headers })).status, 400);
  const disabled = await request('auth/mfa/disable', { grant: verified.body.grant }, { headers });
  assert.equal(disabled.status, 200);
  const nextGrant = await identityGrant(disabled, 'authenticator-setup');
  const next = await request('auth/mfa/setup', { grant: nextGrant }, { headers: bearer(disabled.body.accessToken) });
  assert.equal(next.status, 200);
  assert.notEqual(next.body.setup.secret, oldSecret);
});

test('MFA removal proofs reject different actions, users, sessions, origins and expired grants', async () => {
  const { signed } = await enabledAuthenticator(), headers = bearer(signed.body.accessToken);
  const wrongAction = await identityGrant(signed, 'receiving:1');
  assert.equal((await request('auth/mfa/disable', { grant: wrongAction }, { headers })).status, 403);
  const grant = await identityGrant(signed, 'authenticator-disable');
  const claims = jwt.decode(signed.body.accessToken);
  const alternateToken = await require('../helpers/auth-fixture').session(client, (await client.query('SELECT * FROM users WHERE id=1')).rows[0]);
  assert.equal((await request('auth/mfa/disable', { grant }, { headers: bearer(alternateToken) })).status, 403);
  const owner = await enabledAuthenticator('owner');
  assert.equal((await request('auth/mfa/disable', { grant }, { headers: bearer(owner.signed.body.accessToken) })).status, 403);
  assert.equal((await request('auth/mfa/disable', { grant }, { headers: { ...headers, Origin: 'http://localhost:4300' } })).status, 401);
  await client.query("UPDATE auth_proofs SET expires_at=NOW()-INTERVAL '1 second' WHERE token_hash=$1", [digest(grant)]);
  assert.equal((await request('auth/mfa/disable', { grant }, { headers })).status, 403);
  assert((await client.query('SELECT mfa_secret FROM users WHERE id=$1', [claims.sub])).rows[0].mfa_secret);
  assert.equal((await client.query('SELECT used_at FROM auth_proofs WHERE token_hash=$1', [digest(wrongAction)])).rows[0].used_at, null);
});

test('admins cannot turn off MFA even with a valid removal grant', async () => {
  const signed = await signedIn('admin'), headers = bearer(signed.body.accessToken), claims = jwt.decode(signed.body.accessToken);
  assert.equal((await request('auth/step-up/request', { action: 'authenticator-disable', currentPassword: password }, { headers })).status, 403);
  const user = (await client.query('SELECT * FROM users WHERE id=$1', [claims.sub])).rows[0];
  const grant = await require('../../src/features/auth/security-proofs').create(client, { sessionOrigin: browserOrigin }, 'grant', {}, user, 'authenticator-disable', claims.sid);
  assert.equal((await request('auth/mfa/disable', { grant }, { headers })).status, 403);
  assert((await client.query('SELECT mfa_secret FROM users WHERE id=$1', [claims.sub])).rows[0].mfa_secret);
  assert.equal((await request('auth/me', null, { method: 'GET', headers })).status, 200);
});

test('owners completing onboarding may turn off MFA without gaining management access', async () => {
  await client.query('UPDATE users SET owner_onboarding_required=TRUE WHERE id=3');
  const { signed } = await enabledAuthenticator('owner');
  const grant = await identityGrant(signed, 'authenticator-disable');
  const result = await request('auth/mfa/disable', { grant }, { headers: bearer(signed.body.accessToken) });
  assert.equal(result.status, 200);
  assert.equal(result.body.user.mfa_enabled, false);
  assert.deepEqual(result.body.permissions, []);
  assert.equal(result.body.next, '/owner-onboarding');
});

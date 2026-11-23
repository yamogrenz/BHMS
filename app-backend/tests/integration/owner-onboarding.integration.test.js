const authFixture=require('../helpers/auth-fixture');
require('../helpers/password-breach-mock');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const pool = require('../../src/config/database');
const originalFetch = global.fetch;
let racingHash = '';
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'owner-onboarding-integration-secret';
let client,
  server,
  origin,
  emails = [],
  failMail = false,
  photo,
  helpers,
  deliverReviewMail;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGSERIAL PRIMARY KEY,full_name TEXT,email TEXT UNIQUE,password_hash TEXT,phone_number TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',owner_verification_status TEXT DEFAULT 'not_required',session_version INTEGER DEFAULT 0,password_changed_at TIMESTAMPTZ,profile_image TEXT,onboarding_profile JSONB DEFAULT '{}',created_at TIMESTAMPTZ DEFAULT NOW(),public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,UNIQUE(recipient_id,event_key));`);
  await client.query('ALTER TABLE users ADD COLUMN mobile_verification_status TEXT');
  const migration = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/20261107-owner-onboarding.sql'),
      'utf8',
    )
    .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS');
  await client.query(migration);
  await client.query(migration);
  await authFixture.install(client);
  const db = {
    query: async (...args) => {
      if (racingHash && args[0].startsWith('UPDATE users SET password_hash=$2 WHERE')) {
        await client.query(
          'UPDATE users SET password_hash=$2,session_version=session_version+1 WHERE id=$1',
          [args[1][0], racingHash],
        );
        racingHash = '';
      }
      return client.query(...args);
    },
    connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
  };
  require.cache[require.resolve('../../src/config/database')].exports = db;
  const helperPath = require.resolve('../../src/shared/http-helpers');
  require.cache[helperPath] = {
    id: helperPath,
    filename: helperPath,
    loaded: true,
    exports: { db, idParam: (v) => Number(v), isAdmin: (u) => u.role === 'admin' },
  };
  const mail = require('../../src/features/invitations/invitation-mail');
  require.cache[require.resolve('../../src/features/invitations/invitation-mail')].exports = {
    ...mail,
    mailConfigured: () => true,
  };
  helpers = require('../../src/features/auth/owner-onboarding');
  deliverReviewMail = helpers.deliverReviewMail;
  helpers.deliverReviewMail = async () => {};
  global.fetch = async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      emails.push(JSON.parse(options.body));
      return { ok: !failMail };
    }
    return originalFetch(url, options);
  };
  photo =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } })
        .png()
        .toBuffer()
    ).toString('base64');
});
beforeEach(async () => {
  if (server) await new Promise((r) => server.close(r));
  await client.query(
    'TRUNCATE owner_onboarding_mail,owner_application_events,owner_application_documents,owner_email_verifications,account_notifications,users RESTART IDENTITY CASCADE',
  );
  await client.query(
    "INSERT INTO users(id,full_name,email,role,owner_verification_status) VALUES(100,'Administrator','admin@example.test','admin','not_required'),(101,'Other owner','other@example.test','owner','approved'),(102,'Tenant','tenant@example.test','tenant','not_required')",
  );
  await client.query('TRUNCATE auth_rate_limits,auth_mail_outbox');await authFixture.seed(client);
  emails = [];
  failMail = false;
  const routerPath = require.resolve('../../src/features/auth/owner-onboarding.routes');
  delete require.cache[routerPath];
  delete require.cache[require.resolve('../../src/shared/auth-throttle')];
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(
    require('../../src/shared/session-validation').sessionValidation({
      query: (...a) => client.query(...a),
    }),
  );

  app.use(
    '/api/users/owner-verifications',
    require('../../src/features/users/owner-verifications.routes'),
  );
  delete require.cache[require.resolve('../../src/features/auth/auth.routes')];
  app.use('/api/auth', require('../../src/features/auth/auth.routes'));
  app.use('/api/users', require('../../src/features/users/users.routes'));
  app.get('/api/payments', (_q, r) => r.json({ allowed: true }));
  app.get('/api/support', (_q, r) => r.json({ allowed: true }));
  app.use((error, req, res, next) =>
    res.status(error.status || 500).json({ message: error.message }),
  );
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  global.fetch = originalFetch;
  if (server) await new Promise((r) => server.close(r));
  client?.release();
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const token = (sub = 100, role = 'admin') =>
  authFixture.token({sub,role,ver:0});
async function request(route, body, access, method = body === undefined ? 'GET' : 'POST') {
  ({route,body}=await require('../helpers/public-user-fixture').requestReferences(client,route,body));
  if(route.endsWith('/register')||route==='/api/auth/signup')body={legal:require('../helpers/legal-fixture').acknowledgment(),...body};
  if(route==='/api/auth/owner-onboarding'&&method==='PUT')body={...require('../helpers/legal-fixture').identity(),...body};
  const response = await originalFetch(origin + route, {
    method,
    headers: {
      'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1',
      ...(access ? { Authorization: 'Bearer ' + access } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const type = response.headers.get('content-type') || '';
  return {
    status: response.status,
    body: type.includes('application/json')
      ? await response.json()
      : Buffer.from(await response.arrayBuffer()),
    headers: response.headers,
  };
}
const api = '/api/auth/owner-onboarding';
async function register(email = 'new-owner@example.test') {
  const r = await request(api + '/register', {
    fullName: 'Jamie Owner',
    email,
    password: 'a-strong-owner-password',
    phoneNumber: '09171234567',
  });
  assert.equal(r.status,202,JSON.stringify(r.body));
  const verified=await authFixture.registration(client,r.body,b=>request('/api/auth/verify-registration',b));
  assert.equal(verified.status,201,JSON.stringify(verified.body));
  // Exercise the legacy onboarding-email path with an existing unverified owner.
  await client.query('UPDATE users SET email_verified_at=NULL WHERE id=$1',[verified.body.user.id]);
  return verified.body;
}
async function verify(owner) {
  const r = await request(api + '/email/request', {}, owner.accessToken);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const code = emails.at(-1).text.match(/code is: (\d{6})/)[1];
  const v = await request(
    api + '/email/verify',
    { challenge: r.body.challenge, code },
    owner.accessToken,
  );
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return { challenge: r.body.challenge, code };
}
async function submit(owner, applicantType = 'owner') {
  const a = await request(api, undefined, owner.accessToken);
  const r = await request(
    api,
    {
      version: a.body.version,
      applicantType,
      documents: {
        government_id: photo,
        ...(applicantType === 'manager' ? { authorization: photo } : {}),
      },
      submit: true,
      accepted: true,
    },
    owner.accessToken,
    'PUT',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

test('identity documents require specific current consent and failed submissions do not record it',async()=>{
  const o=await register();await verify(o);
  const body={version:0,applicantType:'owner',documents:{government_id:photo}};
  for(const changes of [{identityConsent:false},{identityConsent:true,identityConsentVersion:'old'}]){
    const result=await request(api,{...body,...changes},o.accessToken,'PUT');
    assert.equal(result.status,changes.identityConsent?409:400);
  }
  const consentCount=async()=>Number((await client.query("SELECT count(*) FROM account_legal_acknowledgments WHERE user_id=$1 AND document_kind='owner_identity_verification'",[o.user.id])).rows[0].count);
  assert.equal(await consentCount(),0);
  const invalid=await request(api,{...body,documents:{government_id:'data:image/png;base64,aW52YWxpZA=='}},o.accessToken,'PUT');
  assert.equal(invalid.status,400);assert.equal(await consentCount(),0);
  const conflict=await request(api,{...body,version:100},o.accessToken,'PUT');assert.equal(conflict.status,409);assert.equal(await consentCount(),0);
  const saved=await request(api,body,o.accessToken,'PUT');assert.equal(saved.status,200);assert.equal(await consentCount(),1);
  const loaded=await request(api,undefined,o.accessToken);assert.equal(loaded.body.identityConsent.version,require('../helpers/legal-fixture').identity().identityConsentVersion);
  assert(loaded.body.identityConsent.acknowledgedAt);
});
test('password corrections do not exhaust signup before an owner or tenant can register', async () => {
  for (let i = 0; i < 12; i++) {
    const result = await request(api + '/register', {
      fullName: 'Jamie Owner', email: 'correction@example.test',
      password: 'too-short', phoneNumber: '09171234567',
    });
    assert.equal(result.status, 400);
  }
  await register();
  const tenant = await request('/api/auth/signup', {
    fullName: 'Jamie Tenant', email: 'correction-tenant@example.test',
    password: 'a-strong-tenant-password', phoneNumber: '09171234567', role: 'tenant',
  });
  assert.equal(tenant.status, 202, JSON.stringify(tenant.body));
});

test('tenant and owner signup use neutral duplicate responses without exposing or changing the account', async () => {
  const owner = await register();
  const before = (await client.query('SELECT * FROM users WHERE id=$1', [owner.user.id])).rows[0];
  for (const endpoint of [api + '/register', '/api/auth/signup']) {
    const result = await request(endpoint, {
      fullName: 'Someone Else', email: owner.user.email.toUpperCase(),
      password: 'another-unrelated-passphrase', phoneNumber: '09171234567', role: 'tenant',
    });
    assert.equal(result.status,202);assert.equal(result.body.challenge.length,43);
    assert.doesNotMatch(result.body.message,/already exists/i);
  }
  const after = (await client.query('SELECT * FROM users WHERE id=$1', [owner.user.id])).rows[0];
  assert.deepEqual(after, before);
});

test('registration creates a resumable restricted draft without exposing credentials or documents', async () => {
  const o = await register();
  assert.equal(o.user.owner_application_status, 'draft');
  assert.equal(o.user.owner_onboarding_required, true);
  assert.equal(o.user.password_hash, undefined);
  const a = await request(api, undefined, o.accessToken);
  assert.equal(a.status, 200);
  assert.equal(a.body.documents.length, 0);
  assert.equal((await request('/api/payments', undefined, o.accessToken)).status, 403);
  assert.equal((await request('/api/support', undefined, o.accessToken)).status, 200);
  assert.equal(
    (
      await request(api + '/register', {
        fullName: 'X',
        email: 'bad',
        password: 'short',
        phoneNumber: '1',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(api + '/register', {
        fullName: 'Jamie',
        email: o.user.email,
        password: 'a-strong-owner-password',
        phoneNumber: '09171234567',
      })
    ).status,
    202,
  );
});
test('OTP is owner-bound, expires, is single-use, and is stored hashed', async () => {
  const o = await register(),
    r = await request(api + '/email/request', {}, o.accessToken);
  assert.equal(r.status, 200);
  const code = emails.at(-1).text.match(/code is: (\d{6})/)[1];
  const row = (await client.query('SELECT * FROM owner_email_verifications')).rows[0];
  assert.notEqual(row.otp_hash, code);
  assert.notEqual(row.challenge_hash, r.body.challenge);
  assert.equal(
    (
      await request(
        api + '/email/verify',
        { challenge: r.body.challenge, code },
        token(101, 'owner'),
      )
    ).status,
    400,
  );
  assert.equal(
    (await request(api + '/email/verify', { challenge: r.body.challenge, code }, o.accessToken))
      .status,
    200,
  );
  assert.equal(
    (await request(api + '/email/verify', { challenge: r.body.challenge, code }, o.accessToken))
      .status,
    400,
  );
  assert(
    (await client.query('SELECT email_verified_at FROM users WHERE id=$1', [o.user.id])).rows[0]
      .email_verified_at,
  );
});
test('five incorrect OTP attempts invalidate the challenge and resends have a persisted cooldown', async () => {
  const o = await register(),
    r = await request(api + '/email/request', {}, o.accessToken),
    code = emails.at(-1).text.match(/code is: (\d{6})/)[1];
  assert.equal((await request(api + '/email/request', {}, o.accessToken)).status, 429);
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await request(
          api + '/email/verify',
          { challenge: r.body.challenge, code: code === '000000' ? '111111' : '000000' },
          o.accessToken,
        )
      ).status,
      400,
    );
  assert.equal(
    (await request(api + '/email/verify', { challenge: r.body.challenge, code }, o.accessToken))
      .status,
    400,
  );
  await client.query(
    "UPDATE owner_email_verifications SET requested_at=NOW()-INTERVAL '2 minutes'",
  );
  const fresh = await request(api + '/email/request', {}, o.accessToken);
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.body.challenge, r.body.challenge);
  await client.query("UPDATE owner_email_verifications SET expires_at=NOW()-INTERVAL '1 second'");
  assert.equal(
    (await request(api + '/email/verify', { challenge: fresh.body.challenge, code }, o.accessToken))
      .status,
    400,
  );
});
test('email delivery failure invalidates the code and lets the saved account recover', async () => {
  const o = await register();
  failMail = true;
  assert.equal((await request(api + '/email/request', {}, o.accessToken)).status, 503);
  assert((await client.query('SELECT used_at FROM owner_email_verifications')).rows[0].used_at);
  assert.equal((await request(api, undefined, o.accessToken)).status, 200);
});
test('unverified owners cannot submit or upload documents even with a forged client state', async () => {
  const o = await register();
  const r = await request(
    api,
    {
      version: 0,
      applicantType: 'owner',
      documents: { government_id: photo },
      submit: true,
      accepted: true,
    },
    o.accessToken,
    'PUT',
  );
  assert.equal(r.status, 403);
  assert.equal((await client.query('SELECT * FROM owner_application_documents')).rowCount, 0);
});
test('manager requires authorization and every submission requires ID and consent', async () => {
  const o = await register();
  await verify(o);
  for (const data of [
    { applicantType: 'owner', documents: {}, accepted: true },
    { applicantType: 'owner', documents: { government_id: photo }, accepted: false },
  ])
    assert.equal(
      (await request(api, { version: 0, ...data, submit: true }, o.accessToken, 'PUT')).status,
      400,
    );
  assert.equal((await client.query('SELECT * FROM owner_application_documents')).rowCount, 0);
  assert.equal((await request(api, {version:0,applicantType:'manager',documents:{government_id:photo},accepted:true,submit:true}, o.accessToken,'PUT')).status,403);
  // Legacy manager drafts keep their classification; public applicants cannot select it.
  await client.query('UPDATE users SET onboarding_profile=$2::jsonb WHERE email=$1',[o.user.email,JSON.stringify({applicantType:'manager'})]);
  await submit(o, 'manager');
  assert.equal((await client.query('SELECT * FROM owner_application_documents')).rowCount, 2);
  const notices = (await client.query('SELECT * FROM account_notifications')).rows;
  assert.equal(notices.length, 1);
  assert.equal(Number(notices[0].recipient_id), 100);
});
test('saved private documents are normalized and accessible only to applicant or admin', async () => {
  const o = await register();
  await verify(o);
  await submit(o);
  const a = await request(api, undefined, o.accessToken),
    url = a.body.documents[0].url;
  assert.equal((await request(url)).status, 401);
  assert.equal((await request(url, undefined, token(101, 'owner'))).status, 404);
  assert.equal((await request(url, undefined, token(102, 'tenant'))).status, 404);
  const privateFile = await request(url, undefined, o.accessToken);
  assert.equal(privateFile.status, 200);
  assert.equal(privateFile.headers.get('cache-control'), 'no-store');
  assert.equal(privateFile.headers.get('content-type'), 'image/webp');
  assert.equal((await sharp(privateFile.body).metadata()).format, 'webp');
  assert.equal((await request(url, undefined, token())).status, 200);
});
test('draft changes are versioned; stale saves and edits during review are rejected', async () => {
  const o = await register();
  await verify(o);
  const body = { version: 0, applicantType: 'owner', documents: { government_id: photo } };
  assert.equal((await request(api, body, o.accessToken, 'PUT')).status, 200);
  assert.equal((await request(api, body, o.accessToken, 'PUT')).status, 409);
  assert.equal(
    (
      await request(
        api,
        { ...body, version: 1, documents: { government_id: null } },
        o.accessToken,
        'PUT',
      )
    ).status,
    200,
  );
  assert.equal((await client.query('SELECT * FROM owner_application_documents')).rowCount, 0);
  await submit(o);
  assert.equal((await request(api, { ...body, version: 3 }, o.accessToken, 'PUT')).status, 409);
});
test('invalid images are rejected before a private document is stored', async () => {
  const o = await register();
  await verify(o);
  assert.equal(
    (
      await request(
        api,
        {
          version: 0,
          applicantType: 'owner',
          documents: { government_id: 'data:image/png;base64,aW52YWxpZA==' },
        },
        o.accessToken,
        'PUT',
      )
    ).status,
    400,
  );
  assert.equal((await client.query('SELECT * FROM owner_application_documents')).rowCount, 0);
});
test('admin requests corrections; owner resubmits; approval unlocks rental APIs and queues review emails', async () => {
  const o = await register();
  await verify(o);
  await submit(o);
  const endpoint = '/api/users/owner-verifications/application/' + o.user.id;
  assert.equal(
    (
      await request(
        endpoint,
        {
          status: 'changes_requested',
          version: 1,
          reason: 'Please upload a clearer government ID.',
        },
        o.accessToken,
      )
    ).status,
    403,
  );
  assert.equal(
    (await request(endpoint, { status: 'changes_requested', version: 1, reason: '' }, token()))
      .status,
    400,
  );
  const changes = await request(
    endpoint,
    { status: 'changes_requested', version: 1, reason: 'Please upload a clearer government ID.' },
    token(),
  );
  assert.equal(changes.status, 200, JSON.stringify(changes.body));
  let a = await request(api, undefined, o.accessToken);
  assert.equal(a.body.status, 'changes_requested');
  assert.match(a.body.reason, /clearer/);
  assert.equal(a.body.history.length, 2);
  await submit(o);
  assert.equal((await request(endpoint, { status: 'approved', version: 1 }, token())).status, 409);
  const approved = await request(endpoint, { status: 'approved', version: 3 }, token());
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal((await request('/api/payments', undefined, o.accessToken)).status, 200);
  const outbox = (await client.query('SELECT * FROM owner_onboarding_mail')).rows;
  assert.equal(outbox.length, 2);
  assert(outbox.every((m) => m.sent_at === null));
  a = await request(api, undefined, o.accessToken);
  assert.equal(a.body.status, 'approved');
  assert.equal(a.body.history.length, 4);
});
test('drafts and missing documents cannot be approved, bulk approval cannot bypass individual review', async () => {
  const o = await register();
  const endpoint = '/api/users/owner-verifications/application/' + o.user.id;
  assert.equal((await request(endpoint, { status: 'approved', version: 0 }, token())).status, 409);
  assert.equal(
    (
      await request(
        '/api/users/owner-verifications',
        {
          owners: [{ id: Number(o.user.id), expectedStatus: 'pending' }],
          verificationStatus: 'approved',
        },
        token(),
      )
    ).status,
    400,
  );
  await verify(o);
  await submit(o);
  await client.query('DELETE FROM owner_application_documents');
  assert.equal((await request(endpoint, { status: 'approved', version: 1 }, token())).status, 400);
});
test('rejection is final for owner edits but preserves login-scoped access to status and Support', async () => {
  const o = await register();
  await verify(o);
  await submit(o);
  const r = await request(
    '/api/users/owner-verifications/application/' + o.user.id,
    { status: 'rejected', version: 1, reason: 'We cannot verify the supplied identity documents.' },
    token(),
  );
  assert.equal(r.status, 200);
  assert.equal((await request(api, undefined, o.accessToken)).status, 200);
  assert.equal((await request('/api/support', undefined, o.accessToken)).status, 200);
  assert.equal((await request('/api/payments', undefined, o.accessToken)).status, 403);
  assert.equal(
    (
      await request(
        api,
        { version: 2, applicantType: 'owner', documents: {}, submit: true, accepted: true },
        o.accessToken,
        'PUT',
      )
    ).status,
    409,
  );
});
test('pending owners can sign back in and resume; their permissions are empty until approval', async () => {
  const o = await register();
  let login = await request('/api/auth/login', {
    email: o.user.email,
    password: 'a-strong-owner-password',
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(login.body.next, '/owner-onboarding');
  assert.deepEqual(login.body.permissions, []);
  assert.equal(login.body.user.owner_application_status, 'draft');
  const me = await request('/api/auth/me', undefined, login.body.accessToken);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.permissions, []);
  await verify(o);
  await submit(o);
  assert.equal(
    (
      await request('/api/auth/signup', {
        role: 'owner',
        fullName: 'Bypass',
        email: 'bypass@example.test',
        password: 'a-strong-owner-password',
        permitImage: photo,
        governmentIdImage: photo,
        businessDocuments: [photo],
      })
    ).status,
    400,
  );
  await request(
    '/api/users/owner-verifications/application/' + o.user.id,
    { status: 'approved', version: 1 },
    token(),
  );
  login = await request('/api/auth/login', {
    email: o.user.email,
    password: 'a-strong-owner-password',
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.next, '/dashboard');
  assert(login.body.permissions.includes('boarding_houses:create'));
});
test('tenant and owner signup use identical Unicode limits and Argon2id storage', async () => {
  for (const role of ['tenant', 'owner']) {
    const route = role === 'owner' ? api + '/register' : '/api/auth/signup';
    const body = {
      fullName: 'Jamie Example',
      email: role + '-unicode@example.test',
      phoneNumber: '09171234567',
      role,
      password: '🦋 cedar glacier orbit '.repeat(3),
    };
    assert.equal((await request(route, { ...body, password: 'a'.repeat(14) })).status, 400);
    assert.equal((await request(route, { ...body, password: 'é'.repeat(129) })).status, 400);
    assert.equal((await request(route, { ...body, password: 'passwordpassword' })).status, 400);
    const pending = await request(route, body);assert.equal(pending.status,202);
    const created=await authFixture.registration(client,pending.body,b=>request('/api/auth/verify-registration',b));
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const stored = (
      await client.query('SELECT password_hash FROM users WHERE id=$1', [created.body.user.id])
    ).rows[0].password_hash;
    assert.match(stored, /^\$argon2id\$/);
    const login = await request('/api/auth/login', { email: body.email, password: body.password });
    assert.equal(login.status, 200, JSON.stringify(login.body));
  }
});
test('breached-password rejection and lookup outages never create accounts or change passwords', async () => {
  await client.query('UPDATE users SET password_hash=$1 WHERE id=102',[await require('../../src/shared/passwords').hashPassword('current test passphrase')]);
  const previous = global.fetch;
  const initialHash=(await client.query('SELECT password_hash FROM users WHERE id=102')).rows[0].password_hash;
  const crypto = require('node:crypto');
  try {
    const breached = 'cedar polar glacier meadow 752193';
    const suffix = crypto.createHash('sha1').update(breached).digest('hex').toUpperCase().slice(5);
    global.fetch = (url, options) =>
      String(url).startsWith('https://api.pwnedpasswords.com/range/')
        ? Promise.resolve({ ok: true, text: async () => suffix + ':23' })
        : previous(url, options);
    for (const role of ['tenant', 'owner']) {
      const result = await request(role === 'owner' ? api + '/register' : '/api/auth/signup', {
        fullName: 'Jamie Example',
        email: role + '-blocked@example.test',
        phoneNumber: '09171234567',
        role,
        password: breached,
      });
      assert.equal(result.status, 400, JSON.stringify(result.body));
      assert.match(result.body.message, /breaches/);
    }
    assert.equal(
      (await request('/api/users/102', { password: breached, currentPassword:'current test passphrase' }, token(102, 'tenant'), 'PUT')).status,
      409,
    );
    global.fetch = (url, options) =>
      String(url).startsWith('https://api.pwnedpasswords.com/range/')
        ? Promise.reject(Error('private-provider-error'))
        : previous(url, options);
    const result = await request(api + '/register', {
      fullName: 'Jamie Example',
      email: 'outage@example.test',
      phoneNumber: '09171234567',
      password: 'river cedar orange comet 82647',
    });
    assert.equal(result.status, 503);
    assert(!result.body.message.includes('private-provider-error'));
    assert.equal(
      Number(
        (
          await client.query(
            "SELECT count(*) FROM users WHERE email LIKE '%-blocked@%' OR email='outage@example.test'",
          )
        ).rows[0].count,
      ),
      0,
    );
    assert.equal(
      (await client.query('SELECT password_hash FROM users WHERE id=102')).rows[0].password_hash,
      initialHash,
    );
  } finally {
    global.fetch = previous;
  }
});
test('legacy tenant, owner and admin logins upgrade bcrypt without forcing a password reset', async () => {
  const bcrypt = require('bcrypt');
  for (const id of [100, 101, 102]) {
    const original = await bcrypt.hash('old-pass', 4);
    await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [id, original]);
    const user = (await client.query('SELECT email FROM users WHERE id=$1', [id])).rows[0];
    const login = await request('/api/auth/login', { email: user.email, password: 'old-pass' });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const updated = (
      await client.query('SELECT password_hash,session_version FROM users WHERE id=$1', [id])
    ).rows[0];
    assert.match(updated.password_hash, /^\$argon2id\$/);
    assert.equal(updated.session_version, 0);
    assert.equal(
      (await request('/api/auth/login', { email: user.email, password: 'old-pass' })).status,
      200,
    );
    assert.equal(
      (await client.query('SELECT password_hash FROM users WHERE id=$1', [id])).rows[0]
        .password_hash,
      updated.password_hash,
    );
  }
});
test('a concurrent password reset cannot be overwritten by a bcrypt hash upgrade', async () => {
  await client.query('UPDATE users SET password_hash=$1 WHERE id=102', [
    await require('bcrypt').hash('old-pass', 4),
  ]);
  const replacement = await require('../../src/shared/passwords').hashPassword(
    'new cedar orbit glacier',
  );
  racingHash = replacement;
  const login = await request('/api/auth/login', {
    email: 'tenant@example.test',
    password: 'old-pass',
  });
  assert.equal(login.status, 401);
  assert.equal(login.body.accessToken, undefined);
  assert.equal(
    (await client.query('SELECT password_hash FROM users WHERE id=102')).rows[0].password_hash,
    replacement,
  );
});
test('profile password updates reject unsafe passwords and cannot bypass email verification', async () => {
  for (const password of ['short', 'passwordpassword', 'x'.repeat(129)])
    assert.equal(
      (await request('/api/users/102', { password }, token(102, 'tenant'), 'PUT')).status,
      400,
    );
  await client.query('UPDATE users SET password_hash=$1 WHERE id=102',[await require('../../src/shared/passwords').hashPassword('current test passphrase')]);
  const originalHash = (await client.query('SELECT password_hash FROM users WHERE id=102')).rows[0].password_hash;
  const password = 'glacier lake cedar moon';
  const updated = await request('/api/users/102', { password,currentPassword:'current test passphrase' }, token(102, 'tenant'), 'PUT');
  assert.equal(updated.status, 409, JSON.stringify(updated.body));
  assert.equal(updated.body.code, 'PASSWORD_CHANGE_OTP_REQUIRED');
  const row = (
    await client.query(
      'SELECT password_hash,session_version,password_changed_at FROM users WHERE id=102',
    )
  ).rows[0];
  assert.equal(row.password_hash, originalHash);
  assert.equal(row.session_version, 0);
  assert.equal(row.password_changed_at, null);
  assert.equal((await request('/api/auth/me', undefined, token(102, 'tenant'))).status, 200);
});
test('password changes are rate limited separately from ordinary profile edits', async () => {
  await client.query(
    "INSERT INTO users(id,full_name,email,role) VALUES(103,'Rate Test','rate@example.test','tenant')",
  );
  await authFixture.seed(client);
  for (let i = 0; i < 5; i++)
    assert.equal(
      (await request('/api/users/103', { password: 'short' }, token(103, 'tenant'), 'PUT')).status,
      400,
    );
  assert.equal(
    (await request('/api/users/103', { password: 'short' }, token(103, 'tenant'), 'PUT')).status,
    429,
  );
  assert.equal(
    (await request('/api/users/103', { fullName: 'Updated Name' }, token(103, 'tenant'), 'PUT'))
      .status,
    200,
  );
});
test('review email failures retry from the outbox and successful mail is not sent twice', async () => {
  const o = await register();
  await verify(o);
  await submit(o);
  await request(
    '/api/users/owner-verifications/application/' + o.user.id,
    { status: 'approved', version: 1 },
    token(),
  );
  const db = {
    query: (...a) => client.query(...a),
    connect: async () => ({ query: (...a) => client.query(...a), release() {} }),
  };
  failMail = true;
  await deliverReviewMail(db);
  let row = (await client.query('SELECT * FROM owner_onboarding_mail')).rows[0];
  assert.equal(row.attempts, 1);
  assert.equal(row.sent_at, null);
  failMail = false;
  await client.query('UPDATE owner_onboarding_mail SET next_attempt_at=NOW()');
  await deliverReviewMail(db);
  row = (await client.query('SELECT * FROM owner_onboarding_mail')).rows[0];
  assert.equal(row.attempts, 2);
  assert(row.sent_at);
  const count = emails.length;
  await deliverReviewMail(db);
  assert.equal(emails.length, count);
});

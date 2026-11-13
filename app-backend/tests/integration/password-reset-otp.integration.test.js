const authFixture=require('../helpers/auth-fixture');
require('../helpers/password-breach-mock');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createHash } = require('node:crypto');
const pool = require('../../src/config/database');
const { bcrypt } = require('../../src/shared/auth');
const originalFetch = global.fetch;
const digest = (value) => createHash('sha256').update(value).digest('hex');
let client,
  server,
  origin,
  emails = [],
  failDelivery = false;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,email TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',password_hash TEXT,session_version INTEGER DEFAULT 0,password_changed_at TIMESTAMPTZ,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE password_resets(id BIGSERIAL PRIMARY KEY,user_id BIGINT REFERENCES users(id),token_hash TEXT UNIQUE NOT NULL,expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());`);
  const migration = fs.readFileSync(
    path.join(__dirname, '../../database/migrations/20261031-password-reset-otp.sql'),
    'utf8',
  );
  await client.query(migration);
  await client.query(migration);
  await authFixture.install(client);
  const dbPath = require.resolve('../../src/config/database');
  require.cache[dbPath].exports = {
    query: (...args) => client.query(...args),
    connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
  };
  const mail = require('../../src/features/invitations/invitation-mail');
  require.cache[require.resolve('../../src/features/invitations/invitation-mail')].exports = {
    ...mail,
    mailConfigured: () => true,
  };
  global.fetch = async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      emails.push(JSON.parse(options.body));
      return { ok: !failDelivery };
    }
    return originalFetch(url, options);
  };
});
beforeEach(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await client.query('TRUNCATE password_resets,users,auth_rate_limits,auth_mail_outbox RESTART IDENTITY CASCADE');
  await client.query(
    "INSERT INTO users(id,email,role,password_hash) VALUES(1,'tenant@example.test','tenant','original'),(2,'owner@example.test','owner','original'),(3,'admin@example.test','admin','original')",
  );
  emails = [];
  failDelivery = false;
  const routerPath = require.resolve('../../src/features/auth/password-recovery.routes');
  delete require.cache[routerPath];
  const app = express();
  app.use(express.json());
  app.use('/auth', require(routerPath));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  global.fetch = originalFetch;
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
});
async function post(endpoint, body) {
  const response = await originalFetch(origin + '/auth/' + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}
async function requestCode(email = 'tenant@example.test') {
  const response = await post('forgot-password', { email });
  assert.equal(response.status, 202);
  for(let i=0;i<10;i++)if(!await require('../../src/features/auth/auth-mail').deliver(require('../../src/config/database')))break;
  return {
    challenge: response.body.challenge,
    code: emails.filter(mail=>/code is \d{6}/.test(mail.text)).at(-1)?.text.match(/code is (\d{6})/)[1],
  };
}
test('tenant, owner and admin must verify an email code, then receive a single-use reset grant', async () => {
  for (const email of ['tenant@example.test', 'owner@example.test', 'admin@example.test']) {
    const request = await requestCode(email);
    const row = (
      await client.query('SELECT * FROM password_resets WHERE token_hash=$1', [
        digest(request.challenge),
      ])
    ).rows[0];
    assert.equal(row.otp_hash, digest(request.challenge + ':' + request.code));
    assert(Math.abs(new Date(row.expires_at) - Date.now() - 600000) < 3000);
    assert.equal(
      (await post('reset-password', { token: request.challenge, password: 'a-long-new-password' }))
        .status,
      400,
    );
    const verified = await post('verify-reset-code', request);
    assert.equal(verified.status, 200);
    assert.equal(verified.headers.get('cache-control'), 'no-store');
    assert.notEqual(verified.body.token, request.challenge);
    assert.equal((await post('verify-reset-code', request)).status, 400);
    assert.equal(
      (
        await post('reset-password', {
          token: verified.body.token,
          password: 'a-long-new-password',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await post('reset-password', {
          token: verified.body.token,
          password: 'a-long-new-password',
        })
      ).status,
      400,
    );
    const user = (await client.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
    assert((await require('../../src/shared/passwords').verifyPassword('a-long-new-password', user.password_hash)).matches);
    assert.equal(user.session_version, 1);
    assert(user.password_changed_at);
  }
});
test('five wrong attempts lock the code, even if the correct code is subsequently entered', async () => {
  const request = await requestCode();
  const wrong = request.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++)
    assert.equal((await post('verify-reset-code', { ...request, code: wrong })).status, 400);
  assert.equal((await post('verify-reset-code', request)).status, 400);
  const row = (await client.query('SELECT * FROM password_resets')).rows[0];
  assert.equal(row.attempts, 5);
  assert(row.used_at);
});
test('expired codes, expired grants, inactive accounts and legacy links cannot reset passwords', async () => {
  const expired = await requestCode();
  await client.query("UPDATE password_resets SET expires_at=NOW()-INTERVAL '1 second'");
  assert.equal((await post('verify-reset-code', expired)).status, 400);
  const active = await requestCode();
  const { body } = await post('verify-reset-code', active);
  await client.query("UPDATE password_resets SET expires_at=NOW()-INTERVAL '1 second'");
  assert.equal(
    (await post('reset-password', { token: body.token, password: 'a-long-new-password' })).status,
    400,
  );
  await client.query(
    "INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(1,$1,NOW()+INTERVAL '10 minutes')",
    [digest('x'.repeat(43))],
  );
  assert.equal(
    (await post('reset-password', { token: 'x'.repeat(43), password: 'a-long-new-password' }))
      .status,
    400,
  );
  const inactive = await requestCode();
  await client.query("UPDATE users SET account_status='suspended' WHERE id=1");
  assert.equal((await post('verify-reset-code', inactive)).status, 400);
});
test('resending replaces the old code and old verified grants', async () => {
  const first = await requestCode(),
    second = await requestCode();
  assert.equal((await post('verify-reset-code', first)).status, 400);
  const verified = await post('verify-reset-code', second);
  assert.equal(verified.status, 200);
  await requestCode();
  assert.equal(
    (await post('reset-password', { token: verified.body.token, password: 'a-long-new-password' }))
      .status,
    400,
  );
});
test('unknown accounts and failed delivery have the same response and do not expose a code', async () => {
  const unknown = await post('forgot-password', { email: 'unknown@example.test' });
  assert.equal(emails.length, 0);
  failDelivery = true;
  const failed = await post('forgot-password', { email: 'tenant@example.test' });
  assert.equal(unknown.status, failed.status);
  assert.equal(unknown.body.message, failed.body.message);
  assert.deepEqual(Object.keys(unknown.body), Object.keys(failed.body));
  assert.equal(failed.body.code, undefined);
  while(await require('../../src/features/auth/auth-mail').deliver(require('../../src/config/database'))){}
  const code = emails[0].text.match(/code is (\d{6})/)[1];
  assert.equal(
    (await post('verify-reset-code', { challenge: failed.body.challenge, code:code==='000000'?'111111':'000000' })).status,
    400,
  );
});
test('a failed safety lookup preserves the verified reset grant for retry and stores no password',async()=>{
  const request=await requestCode();const verified=await post('verify-reset-code',request);const prior=global.fetch;
  try{
    global.fetch=(url,options)=>String(url).startsWith('https://api.pwnedpasswords.com/range/')?Promise.reject(Error('provider timeout')):prior(url,options);
    const password='glacier dawn river orbit 936180';
    const failed=await post('reset-password',{token:verified.body.token,password});assert.equal(failed.status,503);
    assert.equal((await client.query('SELECT used_at FROM password_resets WHERE token_hash=$1',[digest(verified.body.token)])).rows[0].used_at,null);
    assert.equal((await client.query('SELECT password_hash FROM users WHERE id=1')).rows[0].password_hash,'original');
    global.fetch=prior;
    assert.equal((await post('reset-password',{token:verified.body.token,password})).status,200);
  }finally{global.fetch=prior;}
});
test('invalid input and request flooding are rejected without changing passwords', async () => {
  assert.equal((await post('verify-reset-code', { challenge: 'bad', code: '123456' })).status, 400);
  const request = await requestCode();
  const { body } = await post('verify-reset-code', request);
  for (const password of ['short', '😃'.repeat(129)])
    assert.equal((await post('reset-password', { token: body.token, password })).status, 400);
  for (let i = 0; i < 4; i++) await post('forgot-password', { email: 'unknown@example.test' });
  assert.equal((await post('forgot-password', { email: 'unknown@example.test' })).status, 429);
  assert.equal(
    (await client.query('SELECT password_hash FROM users WHERE id=1')).rows[0].password_hash,
    'original',
  );
});

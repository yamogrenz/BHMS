const authFixture=require('../helpers/auth-fixture');
require('../helpers/password-breach-mock');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path');
const express = require('express'),
  jwt = require('jsonwebtoken'),
  sharp = require('sharp');
const { createHmac } = require('node:crypto');
const pool = require('../../src/config/database');
const originalSecret = process.env.JWT_SECRET;
let client,
  server,
  origin,
  scratch,
  png,
  failInsert = false;
before(async () => {
  process.env.JWT_SECRET = 'profile-photo-integration-only';
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'kalirent-profile-'));
  const config = require('../../src/config/paths');
  require.cache[require.resolve('../../src/config/paths')].exports = {
    ...config,
    uploadsDirectory: scratch,
  };
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGSERIAL PRIMARY KEY,full_name TEXT,email TEXT UNIQUE,password_hash TEXT,phone_number TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,account_status TEXT DEFAULT 'active',owner_verification_status TEXT,mobile_verification_status TEXT,session_version INTEGER DEFAULT 0,created_at TIMESTAMPTZ DEFAULT NOW(),permit_image TEXT,government_id_image TEXT,business_documents JSONB DEFAULT '[]',onboarding_profile JSONB,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE images(id BIGSERIAL PRIMARY KEY,owner_id BIGINT REFERENCES users(id),property_id BIGINT,room_id BIGINT,image_type TEXT,file_url TEXT,original_name TEXT,mime_type TEXT,created_at TIMESTAMPTZ DEFAULT NOW());`);
  await client.query((await fs.readFile(path.join(__dirname,'../../database/migrations/20261107-owner-onboarding.sql'),'utf8')).replaceAll('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'));
  await authFixture.install(client);
  const mailModule=require.resolve('../../src/features/invitations/invitation-mail');require(mailModule);require.cache[mailModule].exports={...require(mailModule),mailConfigured:()=>true};
  const query = (sql, args) => {
    if (failInsert && sql.startsWith('INSERT INTO images')) throw Error('test insert failure');
    return client.query(sql, args);
  };
  require.cache[require.resolve('../../src/config/database')].exports = {
    query,
    connect: async () => ({ query, release() {} }),
  };
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  const validate=require('../../src/shared/session-validation').sessionValidation({query});
  app.use((req,res,next)=>{req.originalUrl='/api'+req.url;return validate(req,res,next);});
  app.use('/auth', require('../../src/features/auth/auth.routes'));
  app.use('/images', require('../../src/features/images/images.routes'));
  app.use('/uploads', require('../../src/features/images/file-access').uploadAccess({ query }));
  app.use((error, _req, res, _next) =>
    res
      .status(error.status || 500)
      .json({ message: error.status ? error.message : 'Upload failed.' }),
  );
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  png = await sharp({ create: { width: 20, height: 15, channels: 3, background: '#159575' } })
    .png()
    .toBuffer();
});
beforeEach(async () => {
  failInsert = false;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (scratch) {
    assert(
      path.resolve(scratch).startsWith(path.join(path.resolve(os.tmpdir()), 'kalirent-profile-')),
    );
    await fs.rm(scratch, { recursive: true, force: true });
  }
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
async function signup(role = 'tenant', suffix = role) {
  const image = 'data:image/png;base64,' + png.toString('base64');
  const response = await fetch(origin + (role==='owner'?'/auth/owner-onboarding/register':'/auth/signup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1' },
    body: JSON.stringify({
      legal: require('../helpers/legal-fixture').acknowledgment(),
      fullName: 'Photo ' + role,
      email: suffix + '@example.test',
      password: 'a-profile-password',
      phoneNumber: '09171234567',
      role,
      ...(role === 'owner'
        ? { permitImage: image, governmentIdImage: image, businessDocuments: [image] }
        : {}),
    }),
  });
  assert.equal(response.status,202);const pending=await response.json();
  return authFixture.registration(client,pending,async body=>{const result=await fetch(origin+'/auth/verify-registration',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1'},body:JSON.stringify(body)});assert.equal(result.status,201);return result.json();});
}
async function upload({ setup, token, buffer = png, type = 'image/png', extra, onboarding=false } = {}) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type }), 'profile.png');
  if (!setup) form.append('imageType', 'profile');
  if (extra) form.append('userId', String(extra));
  return fetch(origin + (setup ? '/auth/registration-photo' : onboarding?'/auth/owner-onboarding/profile-photo':'/images'), {
    method: 'POST',
    headers: setup
      ? { 'X-Profile-Setup-Token': setup }
      : token
        ? { Authorization: 'Bearer ' + token }
        : {},
    body: form,
  });
}
test('tenant registration supports optional setup, and login/me retain the uploaded photo', async () => {
  const account = await signup();
  assert(account.profileSetupToken);
  const response = await upload({ setup: account.profileSetupToken });
  assert.equal(response.status, 201);
  const image = await response.json();
  assert.match(image.file_url, /^\/uploads\/profile\/[\w-]+\.webp$/);
  assert.equal(Number(image.owner_id), Number(account.user.id));
  const download = await fetch(origin + image.file_url);
  assert.equal(download.status, 200);
  assert.equal((await sharp(Buffer.from(await download.arrayBuffer())).metadata()).format, 'webp');
  const login = await fetch(origin + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1' },
    body: JSON.stringify({ email: account.user.email, password: 'a-profile-password' }),
  });
  assert.equal(login.status, 200);
  const signedIn = await login.json();
  assert.equal(signedIn.user.profile_image, image.file_url);
  const me = await (
    await fetch(origin + '/auth/me', {
      headers: { Authorization: 'Bearer ' + signedIn.accessToken },
    })
  ).json();
  assert.equal(me.user.profile_image, image.file_url);
});
test('pending owners can add a photo without receiving dashboard access', async () => {
  const account = await signup('owner');
  assert(account.accessToken);
  assert.equal((await upload({token:account.accessToken,onboarding:true})).status,201);
  assert.equal((await upload({token:account.accessToken})).status,403);
  const login = await fetch(origin + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1' },
    body: JSON.stringify({ email: account.user.email, password: 'a-profile-password' }),
  });
  assert.equal(login.status,200);
  const session=await login.json();assert.equal(session.next,'/owner-onboarding');assert.deepEqual(session.permissions,[]);
  assert.equal(
    (
      await fetch(origin + '/auth/me', {
        headers: { Authorization: 'Bearer invalid-setup-token' },
      })
    ).status,
    401,
  );
});
test('tenant, approved owner and admin replace only their own photo and old files are removed', async () => {
  const { createAccessToken } = require('../../src/shared/auth');
  for (const role of ['tenant', 'owner', 'admin']) {
    const user = (
      await client.query(
        "INSERT INTO users(full_name,email,role,owner_verification_status) VALUES($1,$2,$3,'approved') RETURNING *",
        ['Own photo', role + '-existing@example.test', role],
      )
    ).rows[0];
    const token = await authFixture.session(client,user);
    const first = await upload({ token, extra: 1 });
    assert.equal(first.status, 201);
    const previous = await first.json();
    const next = await upload({ token });
    assert.equal(next.status, 201);
    const current = await next.json();
    assert.equal(Number(current.owner_id), Number(user.id));
    assert.notEqual(current.file_url, previous.file_url);
    assert.equal(
      (
        await client.query("SELECT * FROM images WHERE owner_id=$1 AND image_type='profile'", [
          user.id,
        ])
      ).rows.length,
      1,
    );
    await assert.rejects(
      fs.access(path.join(scratch, 'profile', path.basename(previous.file_url))),
    );
    assert.equal(
      (await client.query('SELECT profile_image FROM users WHERE id=$1', [user.id])).rows[0]
        .profile_image,
      current.file_url,
    );
  }
});
test('invalid, expired, wrong-purpose and revoked setup tokens cannot upload', async () => {
  const key = createHmac('sha256', process.env.JWT_SECRET)
    .update('profile-photo-setup-v1')
    .digest();
  for (const token of [
    'invalid',
    jwt.sign({ sub: 1, purpose: 'profile-photo', ver: 0 }, key, { expiresIn: -1 }),
    jwt.sign({ sub: 1, purpose: 'different', ver: 0 }, key),
  ])
    assert.equal((await upload({ setup: token })).status, 401);
  const account = await signup('tenant', 'revoked');
  await client.query('UPDATE users SET session_version=1 WHERE id=$1', [account.user.id]);
  assert.equal((await upload({ setup: account.profileSetupToken })).status, 401);
  assert.equal((await upload()).status, 401);
});
test('malformed/oversized photos do not persist and failed database writes clean up the new file', async () => {
  const account = await signup('tenant', 'validation');
  assert.equal(
    (await upload({ setup: account.profileSetupToken, buffer: Buffer.from('not-an-image') }))
      .status,
    400,
  );
  assert.equal(
    (await upload({ setup: account.profileSetupToken, buffer: Buffer.alloc(5 * 1024 * 1024 + 1) }))
      .status,
    413,
  );
  const before = await fs.readdir(path.join(scratch, 'profile'));
  failInsert = true;
  assert.equal((await upload({ setup: account.profileSetupToken })).status, 500);
  failInsert = false;
  assert.deepEqual(await fs.readdir(path.join(scratch, 'profile')), before);
  assert.equal(
    (await client.query('SELECT profile_image FROM users WHERE id=$1', [account.user.id])).rows[0]
      .profile_image,
    null,
  );
});

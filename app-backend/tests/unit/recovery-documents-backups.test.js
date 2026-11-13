require('../helpers/password-breach-mock');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const express = require('express'),
  jwt = require('jsonwebtoken');
const { createHash } = require('node:crypto');
const queries = [],
  resets = new Map(), jobs=[];
let mail,
  changed = 0,
  server,
  origin,
  scratch;
const oldSecret = process.env.JWT_SECRET,
  networkFetch = global.fetch;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const db = {
  async query(sql, args = []) {
    queries.push({ sql, args });
    if(sql.startsWith('INSERT INTO auth_rate_limits'))return {rows:[{count:1,retry:60}]};
    if(sql.startsWith('INSERT INTO auth_mail_outbox'))jobs.push({id:args[0],kind:args[1],payload:args[2],attempts:0,expires_at:new Date(Date.now()+600000)});
    if(sql.startsWith('SELECT * FROM auth_mail_outbox'))return {rows:jobs.length?[jobs.shift()]:[]};
    if(sql.startsWith('SELECT email FROM users'))return {rows:[{email:'tenant@example.test'}]};
    if (sql.startsWith('SELECT id,email'))
      return { rows: args[0] === 'tenant@example.test' ? [{ id: 1, email: args[0] }] : [] };
    if (sql.startsWith('INSERT INTO password_resets'))
      resets.set(args[1], {
        id: resets.size + 1,
        user_id: 1,
        used: false,
        expires: Date.now() + 600000,
        otp_hash: args[2],
        verified: false,
        attempts: 0,
      });
    if (sql.startsWith('SELECT r.id')) {
      const row = resets.get(args[0]);
      return {
        rows:
          row &&
          !row.used &&
          row.expires > Date.now() &&
          (sql.includes('r.otp_hash FROM') ? !row.verified && row.attempts < 5 : row.verified)
            ? [row]
            : [],
      };
    }
    if (sql.startsWith('UPDATE users SET password_hash')) changed++;
    if (sql.startsWith('UPDATE password_resets SET token_hash')) {
      const entry = [...resets].find(([, row]) => row.id === args[0]);
      resets.delete(entry[0]);
      entry[1].verified = true;
      entry[1].otp_hash = null;
      resets.set(args[1], entry[1]);
    } else if (sql.startsWith('UPDATE password_resets SET attempts')) {
      const row = [...resets.values()].find((row) => row.id === args[0]);
      row.attempts++;
      if (row.attempts >= 5) row.used = true;
    } else if (sql.startsWith('UPDATE password_resets'))
      for (const row of resets.values()) row.used = true;
    return { rows: [], rowCount: 1 };
  },
  async connect() {
    return { query: this.query.bind(this), release() {} };
  },
};
function mock(name, exports) {
  const filename = require.resolve(name);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
mock('../../src/config/database', db);
mock('../../src/config/environment', {});
const invitation = require('../../src/features/invitations/invitation-mail');
mock('../../src/features/invitations/invitation-mail', {
  ...invitation,
  mailConfigured: () => true,
  publicOrigin: () => 'https://example.test',
});
before(async () => {
  process.env.JWT_SECRET = 'private-document-test-only';
  process.env.AUTH_DATA_KEY='55'.repeat(32);
  global.fetch = async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      mail = JSON.parse(options.body);
      return { ok: true };
    }
    return networkFetch(url, options);
  };
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'kalirent-safety-'));
  const app = express();
  app.use(express.json());
  app.use('/auth', require('../../src/features/auth/password-recovery.routes'));
  const { uploadsDirectory } = require('../../src/config/paths');
  const file = path.join(uploadsDirectory, 'permit', 'automated-access-test.webp');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.from('test-private-image'));
  app.use(
    '/uploads',
    require('../../src/features/images/file-access').uploadAccess({
      query: async (sql, args) => ({
        rows:
          args[0] === '/uploads/permit/automated-access-test.webp'
            ? [{ owner_id: 7, image_type: 'permit', file_url: args[0] }]
            : [],
      }),
    }),
  );
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  global.fetch = networkFetch;
  await new Promise((resolve) => server.close(resolve));
  await fs.unlink(
    path.join(
      require('../../src/config/paths').uploadsDirectory,
      'permit',
      'automated-access-test.webp',
    ),
  );
  assert(
    path.resolve(scratch).startsWith(path.join(path.resolve(os.tmpdir()), 'kalirent-safety-')),
  );
  await fs.rm(scratch, { recursive: true, force: true });
  if (oldSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = oldSecret;
});
const post = (endpoint, body) =>
  networkFetch(origin + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
test('recovery hides account existence and requires a single-use email code before changing a password', async () => {
  const existing = await post('/auth/forgot-password', { email: 'tenant@example.test' }),
    body = await existing.json();
  assert.equal(existing.status, 202);
  const unknown = await (
    await post('/auth/forgot-password', { email: 'unknown@example.test' })
  ).json();
  assert.equal(unknown.message, body.message);
  assert.equal(unknown.challenge.length, 43);
  assert.equal(mail,undefined);
  await require('../../src/features/auth/auth-mail').deliver(db);
  const code = mail.text.match(/code is (\d{6})/)[1];
  assert(resets.has(hash(body.challenge)));
  assert(!JSON.stringify(queries).includes(body.challenge));
  assert.equal(
    (
      await post('/auth/reset-password', {
        token: body.challenge,
        password: 'a-long-test-password',
      })
    ).status,
    400,
  );
  const verified = await post('/auth/verify-reset-code', { challenge: body.challenge, code });
  assert.equal(verified.status, 200);
  const { token } = await verified.json();
  assert.equal(
    (await post('/auth/verify-reset-code', { challenge: body.challenge, code })).status,
    400,
  );
  assert.equal(mail.to[0], 'tenant@example.test');
  const reset = await post('/auth/reset-password', { token, password: 'a-long-test-password' });
  assert.equal(reset.status, 200);
  assert.equal(changed, 1);
  assert.equal(
    (await post('/auth/reset-password', { token, password: 'a-long-test-password' })).status,
    400,
  );
  assert.equal(changed, 1);
});
test('expired reset tokens cannot change a password and invalid inputs are rejected', async () => {
  const token = 'x'.repeat(43);
  resets.set(hash(token), {
    id: 99,
    user_id: 1,
    used: false,
    verified: true,
    expires: Date.now() - 1,
  });
  assert.equal(
    (await post('/auth/reset-password', { token, password: 'a-long-test-password' })).status,
    400,
  );
  assert.equal((await post('/auth/reset-password', { token, password: 'short' })).status, 400);
  assert.equal(changed, 1);
});
test('private image downloads require the owner or admin and cannot be cached publicly', async () => {
  const endpoint = origin + '/uploads/permit/automated-access-test.webp';
  assert.equal((await networkFetch(endpoint)).status, 401);
  const auth = (role, sub) => ({
    headers: { Authorization: 'Bearer ' + jwt.sign({ role, sub }, process.env.JWT_SECRET) },
  });
  assert.equal((await networkFetch(endpoint, auth('tenant', 1))).status, 403);
  for (const [role, id] of [
    ['owner', 7],
    ['admin', 9],
  ]) {
    const result = await networkFetch(endpoint, auth(role, id));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(await result.text(), 'test-private-image');
  }
  assert.equal(
    (await networkFetch(origin + '/uploads/unknown.webp', auth('admin', 9))).status,
    404,
  );
});
test('backup verification checks uploaded-file and database hashes and rejects tampering', async () => {
  const { verify } = require('../../scripts/operations/restore');
  await fs.mkdir(path.join(scratch, 'uploads'));
  const data = Buffer.from('dump-fixture'),
    image = Buffer.from('image-fixture');
  await fs.writeFile(path.join(scratch, 'database.dump'), data);
  await fs.writeFile(path.join(scratch, 'uploads', 'photo.webp'), image);
  await fs.writeFile(
    path.join(scratch, 'manifest.json'),
    JSON.stringify({
      version: 1,
      database: { file: 'database.dump', size: data.length, sha256: hash(data) },
      files: [{ path: 'photo.webp', size: image.length, sha256: hash(image) }],
    }),
  );
  assert.equal((await verify(scratch)).files.length, 1);
  await fs.writeFile(path.join(scratch, 'uploads', 'photo.webp'), 'changed');
  await assert.rejects(verify(scratch), /verification failed/);
  await fs.writeFile(path.join(scratch, 'INCOMPLETE'), 'failed');
  await assert.rejects(verify(scratch), /incomplete/);
});

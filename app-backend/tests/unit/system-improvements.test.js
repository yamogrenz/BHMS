const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
for (const name of ['../../src/config/environment', '../../src/config/database']) {
  const filename = require.resolve(name);
  require.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports: name.endsWith('database')
      ? {
          query: () => {
            throw new Error('Unit tests must not query the application database');
          },
        }
      : {},
  };
}
const { normalizeImage, maxBytes } = require('../../src/features/images/image-processing');
const { publicImage } = require('../../src/features/images/file-access');
const { sessionValidation } = require('../../src/shared/session-validation');
const { incoming, describe } = require('../../src/features/system/notifications.routes');
const { pagedQuery } = require('../../src/shared/paged-query');
const { inside } = require('../../scripts/operations/restore');
const path = require('node:path');
const secret = 'system-improvements-unit-test-only';
function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    set() {
      return this;
    },
  };
}
async function validate(user, claims = { sub: 1, role: 'tenant', ver: 2 }, failure = false) {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  try {
    const req = { headers: { authorization: 'Bearer ' + jwt.sign({...claims,sid:'11111111-1111-4111-8111-111111111111'}, secret,{issuer:'kalirent',audience:'kalirent-api'}) } },
      res = response();
    let accepted = false;
    await sessionValidation({
      query: async () => {
        if (failure) throw new Error('Private detail');
        return { rows: user ? [user] : [] };
      },
    })(req, res, () => (accepted = true));
    return { req, res, accepted };
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
}
const active = {
  id: 1,
  role: 'tenant',
  is_active: true,
  account_status: 'active',
  session_version: 2,
};
test('accepts a current active session and rejects disabled, missing, changed-role and revoked sessions', async () => {
  assert.equal((await validate(active)).accepted, true);
  for (const user of [
    null,
    { ...active, is_active: false },
    { ...active, role: 'admin' },
    { ...active, session_version: 3 },
    { ...active, account_status: 'pending_invitation' },
  ]) {
    const result = await validate(user);
    assert.equal(result.accepted, false);
    assert.equal(result.res.statusCode, 401);
  }
});
test('pending and rejected owners are restricted to onboarding rather than signed out', async () => {
  for (const status of ['pending', 'rejected'])
    assert.equal(
      (
        await validate(
          { ...active, role: 'owner', owner_verification_status: status },
          { sub: 1, role: 'owner', ver: 2 },
        )
      ).res.statusCode,
      403,
    );
});
test('session database failures fail closed without leaking details or pretending the token expired', async () => {
  const result = await validate(active, undefined, true);
  assert.equal(result.accepted, false);
  assert.equal(result.res.statusCode, 503);
  assert(!JSON.stringify(result.res.body).includes('Private'));
});
test('public photos exclude identity and verification documents', () => {
  assert(publicImage({ image_type: 'room' }));
  assert(publicImage({ image_type: 'profile' }));
  assert(publicImage({ image_type: 'property', original_name: 'property-photo' }));
  for (const row of [
    { image_type: 'permit' },
    { image_type: 'other' },
    { image_type: 'property', original_name: 'property-permit' },
  ])
    assert.equal(publicImage(row), false);
});
test('image processing decodes, strips metadata, downsizes and emits WebP', async () => {
  const source = await sharp({
    create: { width: 2200, height: 30, channels: 3, background: '#20a080' },
  })
    .jpeg()
    .withMetadata({ orientation: 1 })
    .toBuffer();
  const normalized = await normalizeImage(source),
    metadata = await sharp(normalized).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.width, 2000);
  assert.equal(metadata.exif, undefined);
});
test('image processing rejects fake bytes, SVG and excessive files', async () => {
  for (const source of [
    Buffer.from('not an image'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'),
    Buffer.alloc(maxBytes + 1),
  ])
    await assert.rejects(normalizeImage(source), (error) => error.status === 400);
});
test('notifications follow incoming actions rather than self-generated changes', () => {
  for (const kind of ['booking', 'visit', 'payment', 'maintenance']) {
    const row = { kind, status: 'pending' };
    assert(incoming('owner', row, undefined, true));
    assert(!incoming('owner', row, 'pending', true));
  }
  assert(!incoming('tenant', { kind: 'booking', status: 'cancelled' }, 'pending', true));
  assert(incoming('tenant', { kind: 'payment', status: 'paid' }, 'pending', true));
  assert(incoming('tenant', { kind: 'maintenance', status: 'resolved' }, 'in_progress', true));
  assert(!incoming('admin', { kind: 'lease', status: 'active' }, undefined, true));
  assert(!incoming('admin', { kind: 'user', status: 'tenant' }, undefined, false));
  assert(incoming('admin', { kind: 'property', status: 'pending' }, undefined, false));
});
test('notification messages avoid duplicate Room prefixes', () =>
  assert.match(
    describe('owner', {
      kind: 'booking',
      person: 'Tenant',
      room_number: 'Room 102',
      property: 'Home',
    }),
    /· Room 102 ·/,
  ));
test('paginated queries enforce bounded pages and bind SQL parameters', async () => {
  let call;
  const db = {
    query: async (sql, values) => {
      call = { sql, values };
      return { rows: [{ records: [{ id: 1 }], total: 41 }] };
    },
  };
  const page = await pagedQuery(db, 'SELECT id FROM users WHERE role=$1 ORDER BY id', ['tenant'], {
    page: '2',
    pageSize: '25',
  });
  assert.deepEqual(call.values, ['tenant', 25, 25]);
  assert.match(call.sql, /LIMIT \$2 OFFSET \$3/);
  assert.equal(page.total, 41);
  assert.equal(page.page, 2);
  await assert.rejects(pagedQuery(db, 'SELECT id FROM users', [], { page: '-1' }));
  await assert.rejects(pagedQuery(db, 'SELECT id FROM users', [], { page: 1, pageSize: 1000 }));
});
test('backup path validation prevents escaping the selected archive', () => {
  const root = path.resolve('artifacts', 'backup-test');
  assert.equal(inside(root, 'uploads/a.webp'), path.join(root, 'uploads', 'a.webp'));
  assert.throws(() => inside(root, '../outside'));
});

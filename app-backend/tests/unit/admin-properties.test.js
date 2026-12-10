const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'admin-property-test-only';
let property, counts, queries, released, failure;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (failure && sql.startsWith(failure.sql))
    throw Object.assign(new Error('Private database failure'), { code: failure.code });
  if (sql.startsWith('SELECT id,owner_id')) return { rows: property ? [{ ...property }] : [] };
  if (sql.includes('jsonb_build_object'))
    return { rows: [{ linked_record_counts: { ...counts } }] };
  if (sql.startsWith('UPDATE boarding_houses'))
    return { rows: [{ ...property, status: values[0], rejection_reason: values[2], review_revision: 1 }] };
  if (sql.startsWith('DELETE FROM boarding_houses')) return { rows: [{ id: property.id }] };
  if (sql.includes('SELECT bh.*, u.public_id AS owner_public_id, u.full_name'))
    return {
      rows: [{ ...property, room_count: 2, available_room_count: 1, pending_booking_count: 3 }],
    };
  return { rows: [] };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'),
  filename: require.resolve('../../src/shared/http-helpers'),
  loaded: true,
  exports: {
    db: { query, connect: async () => ({ query, release: () => released++ }) },
    idParam: Number,
    isAdmin: (user) => user.role === 'admin',
    isHouseOwner: async () => true,
  },
};
let server, origin;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/properties', require('../../src/features/properties/boarding-houses.routes.js'));
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  origin = `http://127.0.0.1:${server.address().port}/properties`;
});
beforeEach(() => {
  property = {
    id: 1,
    owner_id: 7,
    name: 'Cozy House',
    status: 'approved',
    permit_images: ['/uploads/retained.jpg'],
  };
  counts = {
    rooms: 0,
    bookings: 0,
    'visit requests': 0,
    leases: 0,
    payments: 0,
    'payment attempts': 0,
  };
  queries = [];
  released = 0;
  failure = null;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const request = (path, method = 'GET', body, role = 'admin') =>
  fetch(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(role
        ? { Authorization: `Bearer ${jwt.sign({ role, sub: 9 }, process.env.JWT_SECRET)}` }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const deletion = { confirmDeletion: true, expectedStatus: 'approved' };
const status = { status: 'suspended', expectedStatus: 'approved', confirmChange: true };

for (const role of [null, 'owner', 'tenant'])
  test(`admin management rejects ${role || 'unauthenticated'} callers before database access`, async () => {
    for (const [path, method, body] of [
      ['/manage/1/deletion-check', 'GET'],
      ['/manage/1/status', 'POST', status],
      ['/manage/1', 'DELETE', deletion],
    ])
      assert.equal((await request(path, method, body, role)).status, role ? 403 : 401);
    assert.equal(queries.length, 0);
  });
test('admin listing includes real room, availability and pending-booking counts', async () => {
  const response = await request('/manage');
  assert.equal(response.status, 200);
  assert.equal((await response.json())[0].room_count, 2);
  assert.match(queries[0].sql, /AS owner_phone_number/);
  assert.match(queries[0].sql, /AS pending_booking_count/);
});
test('deletion check is read-only and returns linked record counts', async () => {
  counts.rooms = 2;
  counts.bookings = 3;
  const response = await request('/manage/1/deletion-check');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.canDelete, false);
  assert.deepEqual(body.linkedRecordCounts, counts);
  assert(queries.every((q) => q.sql.startsWith('SELECT')));
});
for (const id of ['0', '-1', '1junk', '9007199254740993'])
  test(`rejects invalid property id ${id}`, async () => {
    for (const [suffix, method, body] of [
      ['/deletion-check', 'GET'],
      ['/status', 'POST', status],
      ['', 'DELETE', deletion],
    ])
      assert.equal((await request(`/manage/${id}${suffix}`, method, body)).status, 400);
    assert.equal(queries.length, 0);
  });
test('requires explicit confirmation and a known expected status', async () => {
  for (const body of [
    {},
    { ...status, confirmChange: false },
    { ...status, expectedStatus: 'bad' },
    { ...status, status: 'pending' },
    { ...status, expectedStatus: 'pending' },
    { ...status, status: 'rejected', expectedStatus: 'pending' },
    { ...status, expectedReviewRevision: -1 },
  ])
    assert.equal((await request('/manage/1/status', 'POST', body)).status, 400);
  for (const body of [
    {},
    { ...deletion, confirmDeletion: false },
    { ...deletion, expectedStatus: 'bad' },
  ])
    assert.equal((await request('/manage/1', 'DELETE', body)).status, 400);
  assert.equal((await request('/1', 'DELETE', {})).status, 400);
  assert.equal(queries.length, 0);
});
for (const [from, to] of [
  ['approved', 'suspended'],
  ['pending', 'rejected'],
  ['pending', 'approved'],
  ['suspended', 'approved'],
])
  test(`records the review decision from ${from} to ${to} in a transaction`, async () => {
    property.status = from;
    counts.rooms = 5;
    const response = await request('/manage/1/status', 'POST', {
      ...status,
      status: to,
      expectedStatus: from,
      ...(to === 'rejected' ? { rejectionReason: '   Please update the entrance photo.  ' } : {}),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, to);
    assert.deepEqual(body.permit_images, property.permit_images);
    assert.equal(queries[0].sql, 'BEGIN');
    assert.match(queries[1].sql, /FOR UPDATE/);
    assert.deepEqual(queries.find((q) => q.sql.startsWith('UPDATE')).values, [to, 1, to === 'rejected' ? 'Please update the entrance photo.' : null]);
    assert.equal(queries.at(-1).sql, 'COMMIT');
    assert(!queries.some((q) => q.sql.startsWith('DELETE')));
    assert.equal(released, 1);
  });
for (const kind of [
  'rooms',
  'bookings',
  'visit requests',
  'leases',
  'payments',
  'payment attempts',
])
  test(`blocks permanent deletion when linked ${kind} exist`, async () => {
    counts[kind] = 2;
    const response = await request('/manage/1', 'DELETE', deletion);
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, 'PROPERTY_HAS_LINKED_RECORDS');
    assert.equal(body.linkedRecordCounts[kind], 2);
    assert.match(body.message, /Deactivate/);
    assert(!queries.some((q) => q.sql.startsWith('DELETE')));
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
    assert.equal(released, 1);
  });
test('the legacy admin DELETE route cannot bypass linked-record protection', async () => {
  counts.rooms = 1;
  const response = await request('/1', 'DELETE', deletion);
  assert.equal(response.status, 409);
  assert(!queries.some((q) => q.sql.startsWith('DELETE')));
});
test('deletes only the confirmed unlinked property under a parent-row lock', async () => {
  const response = await request('/manage/1', 'DELETE', deletion);
  assert.equal(response.status, 204);
  assert.equal(queries[0].sql, 'BEGIN');
  assert.match(queries[1].sql, /FOR UPDATE/);
  const writes = queries.filter((q) => q.sql.startsWith('DELETE'));
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].values, [1]);
  assert.equal(queries.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});
test('stale status confirmations cannot change or delete the property', async () => {
  property.status = 'suspended';
  for (const [path, method, body] of [
    ['/manage/1/status', 'POST', status],
    ['/manage/1', 'DELETE', deletion],
  ]) {
    const response = await request(path, method, body);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'PROPERTY_CHANGED');
  }
  assert(!queries.some((q) => /^(UPDATE|DELETE)/.test(q.sql)));
});
test('missing properties return 404 without writes', async () => {
  property = null;
  for (const [path, method, body] of [
    ['/manage/1/deletion-check', 'GET'],
    ['/manage/1/status', 'POST', status],
    ['/manage/1', 'DELETE', deletion],
  ])
    assert.equal((await request(path, method, body)).status, 404);
  assert(!queries.some((q) => /^(UPDATE|DELETE)/.test(q.sql)));
  assert.equal(released, 2);
});
test('a concurrent foreign-key conflict rolls back and offers deactivation', async () => {
  failure = { sql: 'DELETE FROM', code: '23503' };
  const response = await request('/manage/1', 'DELETE', deletion);
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, 'PROPERTY_HAS_LINKED_RECORDS');
  assert(!body.message.includes('Private'));
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert.equal(released, 1);
});
test('database failures fail closed without exposing private errors or claiming success', async () => {
  failure = { sql: 'SELECT jsonb' };
  let response = await request('/manage/1/deletion-check');
  assert.equal(response.status, 503);
  assert(!JSON.stringify(await response.json()).includes('Private'));
  response = await request('/manage/1', 'DELETE', deletion);
  assert.equal(response.status, 503);
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert(!queries.some((q) => q.sql.startsWith('DELETE')));
  failure = { sql: 'UPDATE' };
  response = await request('/manage/1/status', 'POST', status);
  assert.equal(response.status, 503);
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert.equal(released, 2);
});

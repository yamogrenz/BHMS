const {publicId}=require('../helpers/public-user-fixture');
const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const oldSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'user-deletion-test-secret';
let rows, queries, released, staged, failure, links, linkCounts;
const query = async (sql, values = []) => {
  queries.push({ sql, values });
  if (sql.startsWith('SELECT id,public_id FROM users')) return {rows:[{id:'1',role:'admin'},...rows].filter(row=>values[0].includes(publicId(row.id))).map(row=>({...row,public_id:publicId(row.id)}))};
  if (sql.startsWith('SELECT id FROM users WHERE public_id=')) { const row=[{id:'1',role:'admin'},...rows].find(row=>publicId(row.id)===values[0]&&(values[1]||String(row.id)===String(values[2]))); return {rows:row?[row]:[],rowCount:row?1:0}; }
  if (sql === 'BEGIN') staged = null;
  if (sql.startsWith('SELECT u.id,u.public_id,u.full_name')) {
    if (failure === 'check') throw new Error('Private database failure');
    return {
      rows: rows
        .filter((row) => values[0].includes(Number(row.id)))
        .map((row) => ({
          ...row,
          linked_record_counts:
            linkCounts[row.id] ||
            Object.fromEntries((links[row.id] || []).map((link) => [link, 1])),
        })),
    };
  }
  if (sql.startsWith('SELECT id,public_id,full_name,email'))
    return { rows: rows.filter((row) => values[0].includes(Number(row.id))) };
  if (sql.startsWith('SELECT u.id'))
    return {
      rows: rows
        .filter((row) => values[0].includes(Number(row.id)))
        .map((row) => ({ id: row.id, linked_records: links[row.id] || [] })),
    };
  if (sql.startsWith('UPDATE users SET session_version')) {
    const target = rows.find((row) => Number(row.id) === values[7]);
    if (!target) return { rows: [], rowCount: 0 };
    target.is_active = values[5];
    return { rows: [{ ...target }], rowCount: 1 };
  }
  if (sql.startsWith('DELETE FROM chat_conversations')) return { rows: [], rowCount: 0 };
  if (sql.startsWith('DELETE')) {
    if (failure === 'fk')
      throw Object.assign(new Error('sensitive constraint detail'), { code: '23503' });
    if (failure === 'write') throw new Error('Database unavailable');
    staged = rows.filter((row) => !values[0].includes(Number(row.id)));
    const deleted = rows.filter((row) => values[0].includes(Number(row.id)));
    return {
      rows: failure === 'count' ? deleted.slice(1) : deleted.map((row) => ({ id: row.id })),
    };
  }
  if (sql === 'COMMIT') {
    if (failure === 'commit') throw new Error('Connection lost');
    if (staged) rows = staged;
  }
  if (sql === 'ROLLBACK') staged = null;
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
  },
};
let server, origin;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/users', require('../../src/features/users/users.routes.js'));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}/users`;
});
beforeEach(() => {
  queries = [];
  released = 0;
  staged = null;
  failure = '';
  links = {};
  linkCounts = {};
  rows = [
    { id: '2', full_name: 'Owner', email: 'owner@example.com', role: 'owner', is_active: true },
    { id: '3', full_name: 'Tenant', email: 'tenant@example.com', role: 'tenant', is_active: true },
    {
      id: '4',
      full_name: 'Other admin',
      email: 'other@example.com',
      role: 'admin',
      is_active: true,
    },
  ];
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  oldSecret === undefined ? delete process.env.JWT_SECRET : (process.env.JWT_SECRET = oldSecret);
});
const request = (
  body = { userIds: [2], confirmDeletion: true },
  role = 'admin',
  path = '/bulk-delete',
  method = 'POST',
) =>
  fetch(origin + path.replace(/^\/(\d+)$/,(_,id)=>'/'+(Number.isSafeInteger(Number(id))&&Number(id)>0?publicId(id):id)).replace(/([?=,])(\d+)(?=,|$)/g,(_,prefix,id)=>prefix+(Number.isSafeInteger(Number(id))&&Number(id)>0?publicId(id):id)), {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(role
        ? { Authorization: `Bearer ${jwt.sign({ sub: '1', role }, process.env.JWT_SECRET)}` }
        : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body ? {...body,...(Array.isArray(body.userIds)?{userIds:body.userIds.map(id=>Number.isSafeInteger(id)&&id>0?publicId(id):id)}:{})}:body),
  });

test('only authenticated administrators can request account deletion', async () => {
  for (const method of ['POST', 'DELETE'])
    for (const role of [null, 'tenant', 'owner', 'guest'])
      assert.equal(
        (await request(undefined, role, method === 'POST' ? '/bulk-delete' : '/2', method)).status,
        role ? 403 : 401,
      );
  assert.equal(queries.length, 0);
});

test('deletion checks require admin access and never write to the database', async () => {
  for (const role of [null, 'owner', 'tenant'])
    assert.equal(
      (await request(undefined, role, '/deletion-check?ids=2', 'GET')).status,
      role ? 403 : 401,
    );
  assert.equal(queries.length, 0);
  const response = await request(undefined, 'admin', '/deletion-check?ids=2,3', 'GET');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).canDelete, true);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert(queries.every((query) => query.sql.startsWith('SELECT')));
  assert.equal(rows.length, 3);
});

test('deletion checks show actual dependency counts without exposing unrelated accounts', async () => {
  linkCounts = { 2: { properties: 3, bookings: 12, payments: 4, leases: 0 } };
  const response = await request(undefined, 'admin', '/deletion-check?ids=2', 'GET');
  const body = await response.json();
  assert.equal(body.canDelete, false);
  assert.equal(body.accounts.length, 1);
  assert.equal(body.accounts[0].email, 'owner@example.com');
  assert.deepEqual(body.accounts[0].linkedRecords, ['properties', 'bookings', 'payments']);
  assert.deepEqual(body.accounts[0].linkedRecordCounts, linkCounts[2]);
  assert.equal(rows[0].is_active, true);
});

test('deletion checks reject malformed IDs, self-selection and missing accounts', async () => {
  for (const query of [
    '',
    'ids=',
    'ids=2,2',
    'ids=2x',
    'ids=-2',
    'ids=0',
    'ids=9007199254740992',
    'ids=' + Array.from({ length: 101 }, (_, i) => i + 2).join(','),
  ])
    assert.equal(
      (await request(undefined, 'admin', '/deletion-check?' + query, 'GET')).status,
      400,
    );
  assert.equal(queries.length, 0);
  assert.equal((await request(undefined, 'admin', '/deletion-check?ids=2,99', 'GET')).status, 404);
  assert.equal(rows.length, 3);
});

test('dependency check failures fail closed and do not leak SQL details', async () => {
  failure = 'check';
  const response = await request(undefined, 'admin', '/deletion-check?ids=2', 'GET');
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.match(body.message, /Could not check/);
  assert(!body.message.includes('Private'));
  assert.equal(rows.length, 3);
});

test('admin can deactivate a linked account through the existing status endpoint without deleting its history', async () => {
  links = { 2: ['properties', 'bookings'] };
  const response = await request({ isActive: false }, 'admin', '/2', 'PUT');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).is_active, false);
  assert.equal(rows[0].role, 'owner');
  assert.equal(rows.length, 3);
  assert.deepEqual(links[2], ['properties', 'bookings']);
  const write = queries.find((query) => query.sql.startsWith('UPDATE'));
  assert.equal(write.values[4], undefined);
  assert.equal(write.values[5], false);
  assert.equal(write.values[6], undefined);
  assert.equal(write.values[7], 2);
  assert(!queries.some((query) => query.sql.startsWith('DELETE')));
});

test('non-admins cannot deactivate themselves or another account', async () => {
  for (const role of ['owner', 'tenant'])
    for (const id of [1, 2])
      assert.equal((await request({ isActive: false }, role, `/${id}`, 'PUT')).status, 403);
  assert(queries.every(query=>query.sql.startsWith('SELECT')));
});
test('requires explicit confirmation and 1–100 unique public account identifiers', async () => {
  for (const body of [
    { userIds: [2] },
    { userIds: [2], confirmDeletion: 'true' },
    { userIds: [], confirmDeletion: true },
    { userIds: [2, 2], confirmDeletion: true },
    { userIds: ['2'], confirmDeletion: true },
    { userIds: [0], confirmDeletion: true },
    { userIds: [-1], confirmDeletion: true },
    { userIds: [1.5], confirmDeletion: true },
    { userIds: [Number.MAX_SAFE_INTEGER + 1], confirmDeletion: true },
    { userIds: Array.from({ length: 101 }, (_, i) => i + 2), confirmDeletion: true },
  ])
    assert.equal((await request(body)).status, 400);
  assert.equal(queries.length, 0);
});
test('prevents deleting the signed-in admin, including within a mixed bulk selection', async () => {
  const response = await request({ userIds: [2, 1], confirmDeletion: true });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /own signed-in account/);
  assert(queries.every(query=>query.sql.startsWith('SELECT')));
  assert.equal(rows.length, 3);
});
test('single DELETE validates the complete identifier and requires confirmation', async () => {
  assert.equal((await request({}, 'admin', '/2', 'DELETE')).status, 400);
  for (const id of ['2x', '-2', '0', '9007199254740992'])
    assert.equal(
      (await request({ confirmDeletion: true }, 'admin', `/${id}`, 'DELETE')).status,
      400,
    );
  assert.equal(queries.length, 0);
});
test('confirmed single deletion returns 204 and preserves every unselected account', async () => {
  const response = await request({ confirmDeletion: true }, 'admin', '/2', 'DELETE');
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
  assert.deepEqual(
    rows.map((row) => row.id),
    ['3', '4'],
  );
  assert(queries.some(query=>/FOR UPDATE/.test(query.sql)));
  assert.equal(queries.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});
test('bulk deletion removes marked accounts of any role in one transaction', async () => {
  const response = await request({ userIds: [3, 4], confirmDeletion: true });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deletedIds: ['3', '4'] });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['2'],
  );
  assert.equal(queries.filter((query) => query.sql.startsWith('DELETE FROM users')).length, 1);
  assert.equal(queries.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});
test('a missing target aborts the whole selection without deleting existing targets', async () => {
  const response = await request({ userIds: [2, 99], confirmDeletion: true });
  assert.equal(response.status, 404);
  assert.match((await response.json()).message, /Refresh/);
  assert.equal(rows.length, 3);
  assert(!queries.some((query) => query.sql.startsWith('DELETE')));
  assert.equal(released, 0);
});
test('linked business records block deletion even for dependencies with cascading FKs', async () => {
  for (const dependency of [
    'properties',
    'bookings',
    'visit requests',
    'leases',
    'messages',
    'merchant account',
    'linked payment account',
    'maintenance requests',
    'payment history',
    'property/room images',
  ]) {
    links = { 2: [dependency] };
    const response = await request({ userIds: [2, 3], confirmDeletion: true });
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.blockedUsers.length, 1);
    assert.equal(body.blockedUsers[0].email, 'owner@example.com');
    assert.deepEqual(body.blockedUsers[0].linkedRecords, [dependency]);
    assert.equal(rows.length, 3);
  }
  assert(!queries.some((query) => query.sql.startsWith('DELETE')));
  assert.equal(released, 10);
});
test('concurrent foreign-key changes roll back everything with a safe conflict message', async () => {
  failure = 'fk';
  const response = await request({ userIds: [2, 3], confirmDeletion: true });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.match(body.message, /No accounts were deleted/);
  assert(!body.message.includes('sensitive'));
  assert.equal(rows.length, 3);
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert.equal(released, 1);
});
test('write, row-count and commit failures are not reported as confirmed deletions', async () => {
  for (const error of ['write', 'count', 'commit']) {
    failure = error;
    const response = await request({ userIds: [2, 3], confirmDeletion: true });
    assert.equal(response.status, 503);
    assert.match((await response.json()).message, /Refresh/);
    assert.equal(rows.length, 3);
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
  }
  assert.equal(released, 3);
});

const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');

// Isolate the route from PostgreSQL while exercising real authentication and authorization.
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'visit-route-test-secret';
let queries = [];
let rows = [{ id: '12', status: 'approved' }];
require.cache[require.resolve('../routes/helpers')] = {
  id: require.resolve('../routes/helpers'),
  filename: require.resolve('../routes/helpers'),
  loaded: true,
  exports: {
    db: { query: async (sql, values) => { queries.push({ sql, values }); return { rows, rowCount: rows.length }; } },
    idParam: (value) => Number(value),
    isAdmin: (user) => user.role === 'admin',
  },
};

let server;
let url;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/visits', require('../routes/visits/visits.routes'));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = `http://127.0.0.1:${server.address().port}/visits/status`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
async function update(role, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}`;
  return fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
}

test('requires authentication and rejects tenant status updates before querying the database', async () => {
  queries = [];
  assert.equal((await update(null, { ids: [12], status: 'approved' })).status, 401);
  assert.equal((await update('tenant', { ids: [12], status: 'approved' })).status, 403);
  assert.equal(queries.length, 0);
});
test('rejects empty IDs, excessive selections, and unsupported statuses', async () => {
  queries = [];
  for (const body of [
    { ids: [], status: 'approved' },
    { ids: ['12'], status: 'approved' },
    { ids: Array(101).fill(12), status: 'approved' },
    { ids: [12], status: 'cancelled' },
  ]) assert.equal((await update('owner', body)).status, 400);
  assert.equal(queries.length, 0);
});
test('owner approval uses a single update restricted to owned properties and pending requests', async () => {
  queries = [];
  rows = [{ id: '12', status: 'approved' }];
  const response = await update('owner', { ids: [12, 13], status: 'approved' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), rows);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, ['approved', [12, 13], false, 7]);
  assert.match(queries[0].sql, /vr\.status='pending'/);
  assert.match(queries[0].sql, /bh\.owner_id=\$4/);
});
test('returns a conflict when no selected pending request is accessible', async () => {
  rows = [];
  assert.equal((await update('owner', { ids: [12], status: 'declined' })).status, 409);
});

async function remove(role, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}`;
  return fetch(url.replace('/status', '/bulk'), { method: 'DELETE', headers, body: JSON.stringify(body) });
}
test('requires authentication and forbids tenants from bulk deleting visit requests', async () => {
  queries = [];
  assert.equal((await remove(null, { ids: [12] })).status, 401);
  assert.equal((await remove('tenant', { ids: [12] })).status, 403);
  assert.equal(queries.length, 0);
});
test('rejects invalid and excessive deletion selections before querying the database', async () => {
  queries = [];
  for (const ids of [undefined, [], ['12'], [0], [-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], Array(101).fill(12)]) {
    assert.equal((await remove('owner', { ids })).status, 400);
  }
  assert.equal(queries.length, 0);
});
test('deletes only selected visits for owned properties regardless of their status', async () => {
  queries = [];
  rows = [{ id: '12' }, { id: '13' }];
  const response = await remove('owner', { ids: [12, 13, 12] });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), rows);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, [[12, 13], false, 7]);
  assert.match(queries[0].sql, /DELETE FROM visit_requests/);
  assert.match(queries[0].sql, /vr\.id=ANY\(\$1::bigint\[\]\)/);
  assert.match(queries[0].sql, /bh\.owner_id=\$3/);
  assert.doesNotMatch(queries[0].sql, /status='pending'/);
});
test('reports a conflict instead of success when no selected owned request was deleted', async () => {
  queries = [];
  rows = [];
  assert.equal((await remove('owner', { ids: [12] })).status, 409);
  assert.equal(queries.length, 1);
});

async function list(role) {
  const headers = {};
  if (role) headers.Authorization = `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}`;
  return fetch(url.replace('/status', ''), { headers });
}
test('tenants can only fetch visit requests they sent, with the property owner details', async () => {
  queries = [];
  rows = [{ id: '12', tenant_id: 7, owner_name: 'Alex Owner', owner_email: 'alex@example.com' }];
  const response = await list('tenant');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), rows);
  assert.deepEqual(queries[0].values, [7]);
  assert.match(queries[0].sql, /WHERE vr\.tenant_id = \$1/);
  assert.doesNotMatch(queries[0].sql, /OR vr\.tenant_id/);
  assert.match(queries[0].sql, /AS owner_name/);
});
test('owner lists remain restricted to requests for their properties', async () => {
  queries = [];
  assert.equal((await list('owner')).status, 200);
  assert.match(queries[0].sql, /WHERE bh\.owner_id = \$1/);
  assert.deepEqual(queries[0].values, [7]);
});
test('guests and unauthenticated callers cannot list private visit requests', async () => {
  queries = [];
  assert.equal((await list(null)).status, 401);
  assert.equal((await list('guest')).status, 403);
  assert.equal(queries.length, 0);
});

async function tenantAction(role, action, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}`;
  return fetch(url.replace('/status', `/mine/${action}`), { method: action === 'cancel' ? 'POST' : 'DELETE', headers, body: JSON.stringify(body) });
}
for (const action of ['cancel', 'bulk']) {
  test(`tenant ${action} requires authentication and rejects other roles`, async () => {
    queries = [];
    for (const role of [null, 'guest', 'owner', 'admin']) assert.equal((await tenantAction(role, action, { ids: [12], confirmAction: true })).status, role ? 403 : 401);
    assert.equal(queries.length, 0);
  });
  test(`tenant ${action} requires explicit confirmation and a bounded valid selection`, async () => {
    queries = [];
    for (const body of [{ ids: [12] }, { ids: [12], confirmAction: 'true' }, ...[undefined, [], ['12'], [0], [-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], Array(101).fill(12)].map(ids => ({ ids, confirmAction: true }))]) {
      assert.equal((await tenantAction('tenant', action, body)).status, 400);
    }
    assert.equal(queries.length, 0);
  });
  test(`tenant ${action} returns a conflict for inaccessible or ineligible requests`, async () => {
    rows = []; queries = [];
    assert.equal((await tenantAction('tenant', action, { ids: [99], confirmAction: true })).status, 409);
    assert.equal(queries.length, 1);
  });
}
test('tenant cancellation atomically updates only their pending records and keeps history', async () => {
  rows = [{ id: '12', tenant_id: 7, status: 'cancelled' }]; queries = [];
  const response = await tenantAction('tenant', 'cancel', { ids: [12, 13, 12], confirmAction: true });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), rows);
  assert.deepEqual(queries[0].values, [7, [12, 13]]);
  assert.match(queries[0].sql, /UPDATE visit_requests SET status='cancelled'/);
  assert.match(queries[0].sql, /tenant_id=\$1 AND id=ANY\(\$2::bigint\[\]\) AND status='pending'/);
  assert.doesNotMatch(queries[0].sql, /DELETE/);
});
test('tenant deletion atomically restricts the selected IDs to their declined/cancelled records', async () => {
  rows = [{ id: '12' }]; queries = [];
  const response = await tenantAction('tenant', 'bulk', { ids: [12, 13], confirmAction: true });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), rows);
  assert.deepEqual(queries[0].values, [7, [12, 13]]);
  assert.match(queries[0].sql, /DELETE FROM visit_requests WHERE tenant_id=\$1 AND id=ANY\(\$2::bigint\[\]\)/);
  assert.match(queries[0].sql, /status IN \('declined','cancelled'\)/);
});

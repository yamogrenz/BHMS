const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');

// Isolate the route from PostgreSQL while exercising real authentication and authorization.
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'visit-route-test-secret';
let queries = [];
let rows = [{ id: '12', status: 'approved' }];
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'),
  filename: require.resolve('../../src/shared/http-helpers'),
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
  app.use('/visits', require('../../src/features/visits/visits.routes.js'));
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
test('deletes only selected owned visits that are declined, cancelled, or approved at least 24 hours ago', async () => {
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
  assert.match(queries[0].sql, /vr\.status IN \('declined','cancelled'\)/);
  assert.match(queries[0].sql, /vr\.status='approved'/);
  assert.match(queries[0].sql, /COALESCE\(vr\.confirmed_visit_at, vr\.preferred_visit_date \+ vr\.preferred_visit_time\)/);
  assert.match(queries[0].sql, /<= NOW\(\) - INTERVAL '24 hours'/);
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
  rows = [{ id: '12', tenant_id: 7, owner_id: 44, owner_name: 'Alex Owner', owner_email: 'alex@example.com' }];
  const response = await list('tenant');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), rows);
  assert.deepEqual(queries[0].values, [7]);
  assert.match(queries[0].sql, /WHERE vr\.tenant_id = \$1/);
  assert.doesNotMatch(queries[0].sql, /OR vr\.tenant_id/);
  assert.match(queries[0].sql, /AS owner_name/);
  assert.match(queries[0].sql, /bh\.owner_id/);
  assert.match(queries[0].sql, /to_char\(vr\.preferred_visit_date, 'YYYY-MM-DD'\) AS preferred_visit_date/);
  assert.match(queries[0].sql, /ARRAY\(SELECT i\.file_url FROM images i WHERE i\.room_id=r\.id AND i\.image_type='room' ORDER BY i\.created_at DESC,i\.id DESC LIMIT 5\) AS room_image_urls/);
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

const editBody = () => ({ preferredVisitDate: '2026-11-02', preferredVisitTime: '10:30', message: ' Updated viewing request. ', expected: { preferredVisitDate: '2026-10-30', preferredVisitTime: '17:52:00', message: 'Original request' } });
async function edit(role, id, body = editBody()) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}`;
  return fetch(url.replace('/status', `/mine/${id}`), { method: 'PATCH', headers, body: JSON.stringify(body) });
}
test('editing a visit requires authentication and the tenant role', async () => {
  queries = [];
  for (const role of [null, 'owner', 'admin', 'guest']) assert.equal((await edit(role, 12)).status, role ? 403 : 401);
  assert.equal(queries.length, 0);
});
test('visit edits validate IDs, real dates, times, message limits and the original snapshot', async () => {
  queries = [];
  for (const id of [0, -1, 'invalid', '1.5', Number.MAX_SAFE_INTEGER + 1]) assert.equal((await edit('tenant', id)).status, 400);
  for (const change of [
    { preferredVisitDate: '2026-02-30' }, { preferredVisitDate: '2025-02-29' }, { preferredVisitTime: '24:00' },
    { preferredVisitTime: '12:99' }, { message: 'x'.repeat(1001) }, { message: null },
    { expected: undefined }, { expected: {} }, { expected: { ...editBody().expected, preferredVisitDate: 'invalid' } },
  ]) assert.equal((await edit('tenant', 12, { ...editBody(), ...change })).status, 400);
  assert.equal(queries.length, 0);
});
test('visit edits atomically restrict ownership, pending status and original values; ignore protected fields', async () => {
  queries = []; rows = [{ id: '12', status: 'pending', message: 'Updated viewing request.' }];
  const response = await edit('tenant', 12, { ...editBody(), status: 'approved', tenantId: 99, roomId: 99 });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), rows[0]);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, ['2026-11-02', '10:30', 'Updated viewing request.', 12, 7, '2026-10-30', '17:52:00', 'Original request']);
  assert.match(queries[0].sql, /SET preferred_visit_date=\$1, preferred_visit_time=\$2, message=\$3/);
  assert.match(queries[0].sql, /id=\$4 AND tenant_id=\$5 AND status='pending'/);
  assert.match(queries[0].sql, /RETURNING \*, to_char\(preferred_visit_date, 'YYYY-MM-DD'\) AS preferred_visit_date/);
  for (const [column, param] of [['preferred_visit_date', 6], ['preferred_visit_time', 7], ['message', 8]]) assert.match(queries[0].sql, new RegExp(`${column} IS NOT DISTINCT FROM \\$${param}`));
});
test('stale, non-pending and inaccessible visit edits return a conflict without an unrestricted fallback', async () => {
  queries = []; rows = [];
  const response = await edit('tenant', 12);
  assert.equal(response.status, 409); assert.match((await response.json()).message, /no longer pending/);
  assert.equal(queries.length, 1);
});
test('visit editing supports previously empty fields and clearing an optional message', async () => {
  queries = []; rows = [{ id: '12', status: 'pending', message: null }];
  assert.equal((await edit('tenant', 12, { ...editBody(), message: '  ', expected: { preferredVisitDate: null, preferredVisitTime: null, message: null } })).status, 200);
  assert.deepEqual(queries[0].values.slice(2), [null, 12, 7, null, null, null]);
});

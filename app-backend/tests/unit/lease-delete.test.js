const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'lease-delete-test-secret';
let queries, lease, released, failure, removedCount;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.includes('FOR UPDATE')) return { rows: lease ? [lease] : [] };
  if (sql.startsWith('DELETE FROM leases')) {
    if (failure === 'delete') throw new Error('Private database details');
    if (failure === 'linked') throw Object.assign(new Error('FK conflict'), { code: '23503' });
    return { rows: removedCount ? [{ id: 1 }] : [], rowCount: removedCount };
  }
  if (sql === 'COMMIT' && failure === 'commit') throw new Error('Commit failed');
  return { rows: [], rowCount: 0 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { connect: async () => ({ query, release: () => released++ }) }, isAdmin: user => user.role === 'admin' },
};
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/leases', require('../../src/features/leases/leases.routes.js'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/leases`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
beforeEach(() => { queries = []; lease = { id: 1, status: 'ended', booking_status: 'completed' }; released = 0; failure = ''; removedCount = 1; });
const remove = (body = { confirmDeletion: true }, role = 'owner', id = '1') => fetch(`${url}/${id}`, { method: 'DELETE', headers: {
  'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: 7 }, process.env.JWT_SECRET)}`,
}, body: JSON.stringify(body) });
test('owner deletes only the ended lease under a lock, preserving bookings, payments and rooms', async () => {
  const response = await remove({ confirmDeletion: true, ownerId: 99 }); assert.equal(response.status, 200);
  assert.equal((await response.json()).deletedId, 1);
  assert.equal(queries[0].sql, 'BEGIN'); assert.match(queries[1].sql, /WHERE l.id=\$1 AND bh.owner_id=\$2 FOR UPDATE OF r,b,l,bh/);
  assert.deepEqual(queries[1].values, [1, 7]);
  const writes = queries.filter(item => /^(DELETE|UPDATE|INSERT)/.test(item.sql));
  assert.equal(writes.length, 1); assert.equal(writes[0].sql, "DELETE FROM leases WHERE id=$1 AND status='ended' RETURNING id");
  assert.deepEqual(writes[0].values, [1]); assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
});
for (const role of ['tenant', 'admin', 'guest']) test(`${role} cannot delete a lease`, async () => { assert.equal((await remove(undefined, role)).status, 403); assert.equal(queries.length, 0); });
for (const body of [{}, { confirmDeletion: false }, { confirmDeletion: 'true' }]) test(`requires explicit confirmation ${JSON.stringify(body)}`, async () => { assert.equal((await remove(body)).status, 400); assert.equal(queries.length, 0); });
for (const id of ['0', '-1', '1junk', '9007199254740993']) test(`rejects invalid id ${id} before database access`, async () => { assert.equal((await remove(undefined, 'owner', id)).status, 400); assert.equal(queries.length, 0); });
for (const status of ['active', 'cancelled']) test(`rejects ${status} leases without deleting anything`, async () => { lease.status = status; assert.equal((await remove()).status, 409); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert(!queries.some(item => item.sql.startsWith('DELETE'))); });
test('an ended lease with a still-active booking cannot be deleted', async () => { lease.booking_status = 'confirmed'; assert.equal((await remove()).status, 409); assert(!queries.some(item => item.sql.startsWith('DELETE'))); });
test('missing or non-owned leases fail without leaking details or deleting any records', async () => { lease = null; assert.equal((await remove()).status, 404); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1); });
for (const kind of ['delete', 'commit', 'row-count', 'linked']) test(`rolls back on ${kind} failure and never claims a successful deletion`, async () => {
  failure = kind; if (kind === 'row-count') removedCount = 0;
  const response = await remove(); assert.equal(response.status, kind === 'linked' ? 409 : 500);
  const result = await response.json(); assert(!result.deletedId); assert(!result.message.includes('Private'));
  assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1);
});
test('unauthenticated deletion cannot access the database', async () => { assert.equal((await fetch(`${url}/1`, { method: 'DELETE' })).status, 401); assert.equal(queries.length, 0); });

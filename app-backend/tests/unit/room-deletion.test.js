const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'room-deletion-test-only';
const roomDeletionRoutes = require('../../src/features/rooms/room-deletion.routes');
let queries, room, snapshot, failure, released, server, url;
const emptyCounts = () =>
  Object.fromEntries(
    [
      'bookings',
      'leases',
      'visit requests',
      'payments',
      'payment attempts',
      'maintenance requests',
      'waitlist entries',
    ].map((key) => [key, 0]),
  );
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (failure && sql.includes(failure.at))
    throw Object.assign(new Error('Sensitive SQL details'), { code: failure.code });
  if (sql.startsWith('SELECT r.id')) return { rows: room ? [room] : [], rowCount: room ? 1 : 0 };
  if (sql.includes('jsonb_build_object')) return { rows: [snapshot], rowCount: 1 };
  if (sql.startsWith('DELETE')) return { rows: [{ id: 10 }], rowCount: 1 };
  return { rows: [], rowCount: 0 };
};
const db = {
  query,
  connect: async () => ({
    query,
    release: () => {
      released++;
    },
  }),
};
before(async () => {
  const app = express();
  app.use('/rooms', roomDeletionRoutes(db));
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  url = `http://127.0.0.1:${server.address().port}/rooms`;
});
beforeEach(() => {
  queries = [];
  room = { id: 10, room_number: '101', owner_id: 7 };
  snapshot = { occupants: 0, linked_record_counts: emptyCounts() };
  failure = null;
  released = 0;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const send = (method = 'DELETE', role = 'owner', id = '10') =>
  fetch(`${url}/${id}${method === 'GET' ? '/deletion-check' : ''}`, {
    method,
    headers: { Authorization: `Bearer ${jwt.sign({ sub: 7, role }, process.env.JWT_SECRET)}` },
  });
const noDeletes = () =>
  assert(!queries.some((q) => q.sql.startsWith('DELETE')), 'No linked history may be deleted');
test('deletes a vacant unlinked room only, under a row lock', async () => {
  assert.equal((await send()).status, 204);
  assert.match(queries[1].sql, /FOR UPDATE OF r$/);
  assert.deepEqual(
    queries.filter((q) => q.sql.startsWith('DELETE')),
    [{ sql: 'DELETE FROM rooms WHERE id=$1 RETURNING id', values: [10] }],
  );
  assert.equal(queries.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});
test('preflight reports vacancy and linked counts without writes', async () => {
  const response = await send('GET');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    canDelete: true,
    occupants: 0,
    linkedRecordCounts: emptyCounts(),
    message: 'This room is vacant and has no linked records.',
  });
  noDeletes();
});
for (const key of Object.keys(emptyCounts()))
  test(`protects vacant rooms with linked ${key}, including historical records`, async () => {
    snapshot.linked_record_counts[key] = 2;
    const check = await send('GET');
    const details = await check.json();
    assert.equal(details.canDelete, false);
    assert.equal(details.linkedRecordCounts[key], 2);
    const response = await send();
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, 'ROOM_HAS_LINKED_RECORDS');
    assert.equal(body.linkedRecordCounts[key], 2);
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
    noDeletes();
    assert.equal(released, 1);
  });
test('blocks occupied rooms even if the linked counts are empty', async () => {
  snapshot.occupants = 1;
  const response = await send();
  assert.equal(response.status, 409);
  assert.equal((await response.json()).occupants, 1);
  noDeletes();
});
test('rechecks at deletion even if a previous preflight allowed deletion', async () => {
  assert.equal((await (await send('GET')).json()).canDelete, true);
  snapshot.linked_record_counts['visit requests'] = 1;
  assert.equal((await send()).status, 409);
  noDeletes();
});
for (const method of ['GET', 'DELETE'])
  test(`does not expose or delete another owner's room on ${method}`, async () => {
    room.owner_id = 99;
    assert.equal((await send(method)).status, 403);
    assert(!queries.some((q) => q.sql.includes('jsonb_build_object')));
    noDeletes();
  });
test('rejects tenants and unauthenticated requests', async () => {
  assert.equal((await send('DELETE', 'tenant')).status, 403);
  assert.equal((await fetch(`${url}/10`, { method: 'DELETE' })).status, 401);
  assert.equal(queries.length, 0);
});
test('returns not found or invalid ID safely', async () => {
  room = null;
  assert.equal((await send()).status, 404);
  noDeletes();
  queries = [];
  assert.equal((await send('DELETE', 'owner', '1abc')).status, 400);
  assert.equal(queries.length, 0);
});
test('fails closed when the linked-record query fails', async () => {
  failure = { at: 'jsonb_build_object' };
  const response = await send();
  assert.equal(response.status, 503);
  assert(!JSON.stringify(await response.json()).includes('Sensitive'));
  noDeletes();
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert.equal(released, 1);
});
test('preserves unexpected linked records when a foreign key blocks the delete', async () => {
  failure = { at: 'DELETE FROM rooms', code: '23503' };
  const response = await send();
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'ROOM_HAS_LINKED_RECORDS');
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert.equal(released, 1);
});

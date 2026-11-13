const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'maintenance-test-secret';
let records, events, photos, queries, ownerId, inactive, eligible, failEvent, snapshot;
const result = (rows) => ({ rows, rowCount: rows.length });
const scoped = (row, sql, values) => {
  const idScope = sql.includes('WHERE m.id=$1'),
    user = Number(values[idScope ? 1 : 0]);
  return (
    (!idScope || Number(row.id) === Number(values[0])) &&
    (sql.includes('AND m.tenant_id=$2') || sql.includes('WHERE m.tenant_id=$1')
      ? Number(row.tenant_id) === user
      : ownerId === user)
  );
};
const query = async (sql, values = []) => {
  queries.push({ sql, values });
  if (sql === 'BEGIN') {
    snapshot = structuredClone({ records, events, photos });
    return result([]);
  }
  if (sql === 'ROLLBACK') {
    if (snapshot) {
      records = snapshot.records;
      events = snapshot.events;
      photos = snapshot.photos;
    }
    return result([]);
  }
  if (sql.startsWith('SELECT id FROM users')) return result(inactive ? [] : [{ id: values[0] }]);
  if (sql.startsWith('SELECT data_url FROM maintenance_request_photos'))
    return result(
      photos
        .filter((photo) => Number(photo.request_id) === Number(values[0]))
        .sort((a, b) => a.position - b.position),
    );
  if (sql.startsWith('INSERT INTO maintenance_request_photos')) {
    photos.push({ request_id: values[0], position: values[1], data_url: values[2] });
    return result([]);
  }
  if (sql.startsWith('SELECT l.id AS lease_id'))
    return result(
      eligible
        ? [
            {
              lease_id: 11,
              room_id: 4,
              room_number: 'Room 101',
              property_name: 'Garden House',
              owner_name: 'Owner',
            },
          ]
        : [],
    );
  if (sql.startsWith('SELECT l.id,l.room_id'))
    return result(
      eligible && Number(values[0]) === 11 && Number(values[1]) === 2
        ? [{ id: 11, room_id: 4, owner_id: ownerId }]
        : [],
    );
  if (sql.startsWith('SELECT * FROM maintenance_requests'))
    return result(
      records.filter(
        (row) => Number(row.tenant_id) === Number(values[0]) && row.client_request_id === values[1],
      ),
    );
  if (sql.startsWith('INSERT INTO maintenance_requests(')) {
    if (
      records.some(
        (row) => row.client_request_id === values[4] && Number(row.tenant_id) === Number(values[2]),
      )
    )
      return result([]);
    const row = {
      id: records.length + 1,
      lease_id: values[0],
      room_id: values[1],
      tenant_id: values[2],
      owner_id: values[3],
      client_request_id: values[4],
      title: values[5],
      description: values[6],
      category: values[7],
      priority: values[8],
      status: 'pending',
      owner_response: '',
      version: 1,
      created_at: '2026-10-28T01:00:00Z',
      updated_at: '2026-10-28T01:00:00Z',
    };
    records.push(row);
    return result([row]);
  }
  if (sql.startsWith('INSERT INTO maintenance_request_events')) {
    if (failEvent) throw Error('private SQL failure');
    const create = values.length === 2;
    events.push({
      id: events.length + 1,
      request_id: values[0],
      actor_id: values[1],
      actor_role: create ? 'tenant' : values[2],
      from_status: create ? null : values[3],
      to_status: create ? 'pending' : values[4],
      note: create ? 'Request submitted.' : values[5],
    });
    return result([]);
  }
  if (sql.startsWith('SELECT m.*'))
    return result(
      records
        .filter((row) => scoped(row, sql, values))
        .map((row) => ({
          ...row,
          photo_count: photos.filter((photo) => photo.request_id === row.id).length,
          room_number: 'Room 101',
          property_name: 'Garden House',
          tenant_name: 'Tenant',
          owner_name: 'Owner',
          current_owner_id: ownerId,
        })),
    );
  if (sql.startsWith('SELECT e.id'))
    return result(
      events
        .filter((event) => Number(event.request_id) === Number(values[0]))
        .map((event) => ({
          ...event,
          actor_name: event.actor_role === 'owner' ? 'Owner' : 'Tenant',
          created_at: '2026-10-28T01:00:00Z',
        })),
    );
  if (sql.startsWith('UPDATE maintenance_requests')) {
    const row = records.find(
      (row) => Number(row.id) === Number(values[0]) && row.version === values[4],
    );
    if (!row) return result([]);
    row.status = values[1];
    if (values[2] === 'owner' && values[3]) row.owner_response = values[3];
    row.version++;
    return result([{ id: row.id }]);
  }
  return result([]);
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'),
  filename: require.resolve('../../src/shared/http-helpers'),
  loaded: true,
  exports: { db: { query, connect: async () => ({ query, release() {} }) } },
};
let server, url;
before(async () => {
  const app = express();
  app.use(express.json({ limit: '40mb' }));
  app.use('/maintenance', require('../../src/features/maintenance/maintenance.routes'));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = `http://127.0.0.1:${server.address().port}/maintenance`;
});
beforeEach(() => {
  records = [];
  events = [];
  photos = [];
  queries = [];
  ownerId = 7;
  inactive = false;
  eligible = true;
  failEvent = false;
  snapshot = null;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
const body = {
  leaseId: 11,
  clientRequestId: '00000000-0000-4000-8000-000000000001',
  title: 'Leaking faucet',
  description: 'The bathroom faucet has been leaking since last night.',
  category: 'plumbing',
  priority: 'normal',
};
const request = (suffix = '', method = 'GET', body, sub = 2, role = 'tenant') =>
  fetch(url + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub, role }, process.env.JWT_SECRET)}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
const create = () => request('', 'POST', body);
const issuePhoto =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
test('private photo attachments are atomic, included in retry identity, and omitted from list responses', async () => {
  const payload = { ...body, photos: [issuePhoto] };
  const saved = await request('', 'POST', payload);
  assert.equal(saved.status, 201);
  assert.deepEqual((await saved.json()).photos, [issuePhoto]);
  assert.equal((await request('', 'POST', payload)).status, 200);
  assert.equal(photos.length, 1);
  assert.equal((await request('', 'POST', { ...payload, photos: [] })).status, 409);
  const list = await (await request()).json();
  assert.equal(list[0].photo_count, 1);
  assert.equal(list[0].photos, undefined);
  assert.equal((await request('/1', 'GET', undefined, 3)).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 8, 'owner')).status, 404);
  assert.deepEqual((await (await request('/1', 'GET', undefined, 7, 'owner')).json()).photos, [
    issuePhoto,
  ]);
});
test('photos reject unsupported content, remote URLs, forged types, excess files and oversize files before writes', async () => {
  for (const invalid of [
    null,
    'photo',
    [issuePhoto, issuePhoto, issuePhoto, issuePhoto],
    ['https://example.test/private.png'],
    ['data:image/svg+xml;base64,PHN2Zy8+'],
    ['data:image/jpeg;base64,aGVsbG8='],
    ['data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')],
  ]) {
    assert.equal((await request('', 'POST', { ...body, photos: invalid })).status, 400);
  }
  assert.equal(records.length, 0);
  assert.equal(photos.length, 0);
});
test('photo attachments roll back with the request if writing its history fails', async () => {
  failEvent = true;
  assert.equal((await request('', 'POST', { ...body, photos: [issuePhoto] })).status, 500);
  assert.equal(records.length, 0);
  assert.equal(photos.length, 0);
});
const update = (status = 'in_progress', note = '', version = 1, sub = 7, role = 'owner') =>
  request('/1', 'PATCH', { status, note, expectedVersion: version }, sub, role);
test('authentication, role and active account checks run before private records are accessed', async () => {
  assert.equal((await fetch(url)).status, 401);
  for (const role of ['admin', 'guest'])
    assert.equal((await request('', 'GET', undefined, 1, role)).status, 403);
  assert.equal(queries.length, 0);
  inactive = true;
  assert.equal((await create()).status, 403);
  assert.equal(records.length, 0);
});
test('tenant submission derives tenant, room and receiving owner from the current leased room', async () => {
  const response = await request('', 'POST', {
    ...body,
    tenantId: 99,
    ownerId: 88,
    roomId: 77,
    status: 'resolved',
  });
  assert.equal(response.status, 201);
  const value = await response.json();
  assert.equal(Number(value.tenant_id), 2);
  assert.equal(Number(value.owner_id), 7);
  assert.equal(Number(value.room_id), 4);
  assert.equal(value.status, 'pending');
  assert.equal(value.events.length, 1);
  assert.equal(value.events[0].actor_role, 'tenant');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
test('an identical submission retry creates one request and one event', async () => {
  assert.equal((await create()).status, 201);
  assert.equal((await create()).status, 200);
  assert.equal(records.length, 1);
  assert.equal(events.length, 1);
  assert.equal((await request('', 'POST', { ...body, title: 'Different issue' })).status, 409);
  assert.equal(records.length, 1);
});
test('requests cannot target another tenant lease or a future/ended tenancy', async () => {
  assert.equal((await request('', 'POST', body, 3)).status, 400);
  eligible = false;
  assert.equal((await create()).status, 400);
  assert.equal(records.length, 0);
});
test('owners cannot submit tenant requests or query tenant room options', async () => {
  assert.equal((await request('', 'POST', body, 7, 'owner')).status, 403);
  assert.equal((await request('/options', 'GET', undefined, 7, 'owner')).status, 403);
  assert.equal(records.length, 0);
});
test('list, details and audit history are restricted to the requesting tenant or current property owner', async () => {
  await create();
  assert.equal((await (await request()).json()).length, 1);
  assert.equal((await (await request('', 'GET', undefined, 3)).json()).length, 0);
  assert.equal((await request('/1', 'GET', undefined, 3)).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 8, 'owner')).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 7, 'owner')).status, 200);
  ownerId = 8;
  assert.equal((await request('/1', 'GET', undefined, 7, 'owner')).status, 404);
  assert.equal((await request('/1', 'GET', undefined, 8, 'owner')).status, 200);
});
test('owner progresses a request, posts notes and resolves it with a complete actor history', async () => {
  await create();
  assert.equal((await update('in_progress', 'Plumber visiting tomorrow.', 1)).status, 200);
  assert.equal((await update('in_progress', 'Parts have arrived.', 2)).status, 200);
  assert.equal((await update('resolved', 'Faucet replaced.', 3)).status, 200);
  const value = await (await request('/1')).json();
  assert.equal(value.status, 'resolved');
  assert.equal(value.version, 4);
  assert.equal(value.owner_response, 'Faucet replaced.');
  assert.deepEqual(
    value.events.map((event) => event.actor_role),
    ['tenant', 'owner', 'owner', 'owner'],
  );
  assert.equal((await update('in_progress', 'Reopen', 4)).status, 409);
});
test('owner can resolve a pending request directly and resolved history remains immutable', async () => {
  await create();
  assert.equal((await update('resolved', '', 1)).status, 200);
  const value = await (await request('/1')).json();
  assert.equal(value.status, 'resolved');
  assert.equal(value.version, 2);
  assert.equal(value.events.length, 2);
  assert.equal(value.events[1].from_status, 'pending');
  assert.equal(value.events[1].to_status, 'resolved');
  assert.equal(value.events[1].actor_role, 'owner');
  assert.equal((await update('pending', 'Reopen', 2)).status, 409);
  assert.equal((await update('cancelled', '', 2, 2, 'tenant')).status, 409);
  assert.equal(events.length, 2);
});
test('declining requires an explanation and is visible to the tenant', async () => {
  await create();
  assert.equal((await update('declined', 'no', 1)).status, 400);
  assert.equal((await update('declined', 'This appliance belongs to the tenant.', 1)).status, 200);
  assert.equal(
    (await (await request('/1')).json()).owner_response,
    'This appliance belongs to the tenant.',
  );
  assert.equal((await update('in_progress', '', 2)).status, 409);
});
test('tenant can cancel only a pending own request; owners and other tenants cannot impersonate them', async () => {
  await create();
  assert.equal((await update('resolved', '', 1, 2, 'tenant')).status, 403);
  assert.equal((await update('cancelled', '', 1, 7, 'owner')).status, 403);
  assert.equal((await update('cancelled', '', 1, 3, 'tenant')).status, 404);
  assert.equal((await update('cancelled', 'Cancelled by tenant.', 1, 2, 'tenant')).status, 200);
  assert.equal(events.at(-1).actor_role, 'tenant');
  assert.equal((await update('cancelled', '', 2, 2, 'tenant')).status, 409);
});
test('tenant cannot cancel after the owner starts work', async () => {
  await create();
  await update();
  assert.equal((await update('cancelled', '', 2, 2, 'tenant')).status, 409);
  assert.equal(records[0].status, 'in_progress');
});
test('stale versions and unchanged updates cannot overwrite a newer response', async () => {
  await create();
  await update('pending', 'Inspecting this afternoon.', 1);
  assert.equal((await update('declined', 'Out of scope.', 1)).status, 409);
  assert.equal((await update('pending', 'Inspecting this afternoon.', 2)).status, 409);
  assert.equal(records[0].owner_response, 'Inspecting this afternoon.');
  assert.equal(events.length, 2);
});
test('record and event failures roll back together without exposing database errors', async () => {
  failEvent = true;
  let response = await create();
  assert.equal(response.status, 500);
  assert(!JSON.stringify(await response.json()).includes('private SQL'));
  assert.equal(records.length, 0);
  failEvent = false;
  await create();
  failEvent = true;
  response = await update();
  assert.equal(response.status, 500);
  assert.equal(records[0].status, 'pending');
  assert.equal(records[0].version, 1);
  assert.equal(events.length, 1);
});
test('invalid fields, request identifiers and unsupported status changes are rejected', async () => {
  for (const change of [
    { leaseId: '11x' },
    { clientRequestId: 'bad' },
    { title: 'x' },
    { description: 'short' },
    { category: 'unsafe' },
    { priority: 'urgent' },
    { description: 'x'.repeat(2001) },
  ])
    assert.equal((await request('', 'POST', { ...body, ...change })).status, 400);
  await create();
  for (const change of [
    { expectedVersion: '1' },
    { expectedVersion: 0 },
    { note: 'x'.repeat(1001) },
    { status: 'deleted' },
  ])
    assert.equal(
      (
        await request(
          '/1',
          'PATCH',
          { status: 'in_progress', expectedVersion: 1, ...change },
          7,
          'owner',
        )
      ).status,
      400,
    );
  assert.equal((await request('/1x')).status, 400);
  assert.equal(records[0].version, 1);
});

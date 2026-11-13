const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'property-photo-test-secret';
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
const existing = ['/uploads/old.png', '/uploads/keep.png'];
let queries, connected, released, failMetadata;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.startsWith('SELECT owner_id')) return { rows: [{ owner_id: 7, permit_images: existing }] };
  if (sql.startsWith('UPDATE boarding_houses')) return { rows: [{ id: 1, name: values[0], permit_images: values[14] ? JSON.parse(values[14]) : existing }] };
  if (failMetadata && sql.startsWith('INSERT INTO images')) throw new Error('Metadata write failed');
  return { rows: [], rowCount: 1 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: {
    db: { query, connect: async () => { connected++; return { query, release: () => released++ }; } },
    idParam: Number, isAdmin: user => user.role === 'admin',
    isHouseOwner: async (user, id) => id === 1 && (user.role === 'admin' || Number(user.sub) === 7),
  },
};
let server, url;
before(async () => {
  const app = express();
  app.use(express.json({ limit: '40mb' }));
  app.use('/properties', require('../../src/features/properties/boarding-houses.routes.js'));
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${server.address().port}/properties/1`;
});
beforeEach(() => { queries = []; connected = released = 0; failMetadata = false; });
after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
const update = (body, role = 'owner', sub = 7) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` }, body: JSON.stringify(body) });
test('saves retained and added photos with details in one transaction and removes stale metadata', async () => {
  const photos = [existing[1], photo];
  const response = await update({ name: 'Updated house', permitImages: photos });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).permit_images, photos);
  assert.equal(queries[0].sql, 'BEGIN');
  assert.match(queries[1].sql, /FOR UPDATE/);
  const updateQuery = queries.find(q => q.sql.startsWith('UPDATE'));
  assert.equal(updateQuery.values[14], JSON.stringify(photos));
  assert.deepEqual(queries.find(q => q.sql.startsWith('DELETE FROM images')).values, [1, photos]);
  assert.equal(queries.filter(q => q.sql.startsWith('INSERT INTO images')).length, 2);
  assert.equal(queries.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});
test('does not overwrite photos or open a transaction for a details-only update', async () => {
  const response = await update({ name: 'New name' });
  assert.equal(response.status, 200);
  assert.equal(connected, 0);
  assert.equal(queries[0].values[14], null);
});
for (const [label, photos] of [['empty', []], ['too many', Array(6).fill(photo)], ['non-array', photo], ['non-string', [1]], ['foreign URL', ['/uploads/other-property.png']], ['SVG', ['data:image/svg+xml;base64,aGVsbG8=']], ['invalid Base64', ['data:image/png;base64,A']]]) {
  test(`rejects ${label} photo payloads without updating the property`, async () => {
    const response = await update({ permitImages: photos });
    assert.equal(response.status, 400);
    assert(!queries.some(q => q.sql.startsWith('UPDATE')));
    assert(!queries.some(q => q.sql === 'COMMIT'));
    assert.equal(released, connected);
  });
}
test('rejects an image over 5 MB', async () => {
  const response = await update({ permitImages: [`data:image/png;base64,${Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')}`] });
  assert.equal(response.status, 400);
  assert(!queries.some(q => q.sql.startsWith('UPDATE')));
});
test('rolls back both details and photos if image metadata cannot be saved', async () => {
  failMetadata = true;
  const response = await update({ name: 'Changed', permitImages: [photo] });
  assert.equal(response.status, 500);
  assert.equal(queries.at(-1).sql, 'ROLLBACK');
  assert(!queries.some(q => q.sql === 'COMMIT'));
  assert.equal(released, 1);
});
test('uses the property owner for photo metadata when an admin edits it', async () => {
  const response = await update({ permitImages: [photo] }, 'admin', 9);
  assert.equal(response.status, 200);
  assert.equal(queries.find(q => q.sql.startsWith('INSERT')).values[0], 7);
});
for (const [role, sub] of [['owner', 99], ['tenant', 7]]) {
  test(`blocks ${role} without property-edit access`, async () => {
    const response = await update({ permitImages: [photo] }, role, sub);
    assert.equal(response.status, 403);
    assert.equal(queries.length, 0);
  });
}

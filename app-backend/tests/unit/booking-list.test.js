const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'booking-list-test-secret';
const queries = [];
const record = { id: 10, tenant_name: 'Alice Brown', tenant_email: 'alice@example.com', tenant_phone: '09171234567' };
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: {
    db: { query: async (sql, values) => { queries.push({ sql, values }); return { rows: [record] }; } },
    isAdmin: user => user.role === 'admin',
  },
};
let server, url;
before(async () => {
  const app = express();
  app.use('/bookings', require('../../src/features/bookings/bookings.routes.js'));
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${server.address().port}/bookings`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
for (const [role, sub] of [['owner', 7], ['tenant', 2], ['admin', 9]]) {
  test(`returns sender profile data with the existing ${role} access scope`, async () => {
    queries.length = 0;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [record]);
    assert.match(queries[0].sql, /u\.phone_number AS tenant_phone/);
    assert.match(queries[0].sql, /u\.email AS tenant_email/);
    assert.match(queries[0].sql, /bh\.name AS boarding_house_name,bh\.owner_id/);
    assert.match(queries[0].sql, /r\.room_type/);
    assert.match(queries[0].sql, /i\.image_type='room'.*LIMIT 1\) AS room_thumbnail/);
    if (role === 'admin') assert.deepEqual(queries[0].values, []);
    else {
      assert.match(queries[0].sql, /WHERE b\.tenant_id=\$1 OR bh\.owner_id=\$1/);
      assert.deepEqual(queries[0].values, [sub]);
    }
  });
}
test('requires authentication before querying tenant contact details', async () => {
  queries.length = 0;
  const response = await fetch(url);
  assert.equal(response.status, 401);
  assert.equal(queries.length, 0);
});

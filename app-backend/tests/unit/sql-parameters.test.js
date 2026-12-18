const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');

// Capture the actual SQL and parameters at the pg boundary without a database.
// node --test runs this file in its own process.
const calls = [];
const dbPath = require.resolve('../../src/config/database');
require.cache[dbPath] = {
  id: dbPath, filename: dbPath, loaded: true,
  exports: {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('INSERT INTO auth_rate_limits')) return { rows: [{ count: 1 }] };
      return { rows: [] };
    },
  },
};

let server, base;
before(async () => {
  process.env.JWT_SECRET = 'local-binding-tests-only';
  process.env.CORS_ORIGINS = 'https://app.example.test';
  const app = express();
  app.use(express.json());
  app.use('/rooms', require('../../src/features/rooms/rooms.routes'));
  app.use('/auth', require('../../src/features/auth/auth.routes'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(() => { calls.length = 0; });
after(() => server && new Promise(resolve => server.close(resolve)));

test('SQL binding: the login lookup keeps the normalized email separate from SQL', async () => {
  const password = 'SyntheticPassword2026!';
  const emails = ["O'Brien@example.test", 'Sample+team@example.test'];
  const statements = [];
  for (const email of emails) {
    calls.length = 0;
    const response = await fetch(base + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: process.env.CORS_ORIGINS, 'X-KALIrent-Session': '1' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 401);
    const lookup = calls.find(c => /FROM users WHERE lower\(email\) = \$1/.test(c.sql));
    assert.ok(lookup);
    assert.deepEqual(lookup.values, [email.toLowerCase()]);
    assert.ok(calls.every(c => !c.sql.toLowerCase().includes(email.toLowerCase()) && !c.sql.includes(password)));
    statements.push(lookup.sql);
  }
  assert.equal(statements[0], statements[1]);
});

test('SQL binding: room search, filters, price and pagination use a stable query', async () => {
  for (const [filters, expected] of [
    [{ boardingHouseId: 102, roomType: 'Single', barangay: 'San  Juan', q: "O'Brien House", maxPrice: '1234.50', limit: 20, offset: 40 },
      ['102', 'single', 'san juan', "o'brien house", 123450, 20, 40]],
    [{ boardingHouseId: 207, roomType: 'Double', barangay: 'Poblacion', q: '100%_furnished', maxPrice: '800', limit: 10, offset: 0 },
      ['207', 'double', 'poblacion', '100%_furnished', 80000, 10, 0]],
  ]) {
    const response = await fetch(base + '/rooms?' + new URLSearchParams(filters));
    assert.equal(response.status, 200);
    assert.deepEqual(calls.at(-1).values, expected);
    assert.match(calls.at(-1).sql, /LIMIT \$6 OFFSET \$7/);
    assert.ok(!calls.at(-1).sql.toLowerCase().includes(expected[3]));
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].sql, calls[1].sql);
});

test('Room search rejects malformed IDs, pagination and unsupported choices before querying', async () => {
  for (const query of ['boardingHouseId=abc', 'limit=101', 'limit=10&offset=-1', 'availability=unknown', 'pricePeriod=week', 'q=one&q=two']) {
    const response = await fetch(base + '/rooms?' + query);
    assert.equal(response.status, 400, query);
  }
  assert.equal(calls.length, 0);
});

test('SQL binding: a booking decision binds the reviewer scope, notes and decline reason', async () => {
  const review = require('../../src/features/bookings/booking-review');
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('FOR UPDATE OF r,bh')) return { rows: [{ id: 15 }] };
      if (sql.includes('FOR UPDATE OF b')) return { rows: [{ id: 21, room_id: 15, status: 'pending' }] };
      if (sql.startsWith('UPDATE bookings')) return { rows: [{ id: 21 }], rowCount: 1 };
      return { rows: [] };
    },
    release() {},
  };
  const res = { code: 200, status(code) { this.code = code; return this; }, json() {} };
  const body = { status: 'rejected', notes: "Owner's note", declineReason: "The room isn't ready." };
  await review({ connect: async () => client })({ params: { id: '21' }, user: { role: 'owner', sub: 37 }, body }, res);
  assert.equal(res.code, 200);
  const locks = calls.filter(c => c.sql.includes('FOR UPDATE'));
  assert.equal(locks.length, 2);
  for (const lock of locks) {
    assert.match(lock.sql, /b\.id=\$1/);
    assert.match(lock.sql, /bh\.owner_id=\$2/);
    assert.deepEqual(lock.values, [21, 37, false]);
  }
  const update = calls.find(c => c.sql.startsWith('UPDATE bookings'));
  assert.match(update.sql, /notes=COALESCE\(\$3,notes\),decline_reason=\$4/);
  assert.deepEqual(update.values, [21, 'rejected', body.notes, body.declineReason]);
  assert.ok(calls.every(c => !c.sql.includes(body.notes) && !c.sql.includes(body.declineReason)));
  assert.equal(calls.at(-1).sql, 'COMMIT');
});

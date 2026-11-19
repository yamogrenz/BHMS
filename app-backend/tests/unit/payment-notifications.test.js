const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'payment-notification-test-secret';
const queries = [];
const query = async (sql, values) => {
  queries.push({ sql, values });
  if(sql.startsWith('SELECT p.payment_for'))return {rowCount:1,rows:[{payment_for:'rent',payment_method:'gcash',submitted_by_role:'tenant',gcash_account_name:'Owner',gcash_number:'09171234567',cash_enabled:true}]};
  if (sql.includes('FOR UPDATE')) return { rowCount: values[1] === 2 ? 1 : 0, rows: values[1] === 2 ? [{ monthly_rate: '1500.00', start_month: '2026-10', gcash_account_name: 'Owner', gcash_number: '09171234567' }] : [] };
  return { rowCount: 1, rows: [{ id: 1, submitted_by_role: sql.includes("'pending'") ? 'tenant' : values?.[5] }] };
};
const paymentBody = { bookingId: 1, amount: 1500, paymentMethod: 'gcash', rentMonth: '2026-10', referenceNumber: '1234567890123', proofImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC', gcashAccountName: 'Owner', gcashNumber: '09171234567' };
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: {
    db: { query, connect: async () => ({ query, release() {} }) },
    idParam: Number,
    isAdmin: (user) => user.role === 'admin',
    getBookingWithAccess: async () => ({ tenant_id: 2, owner_id: 7 }),
    canAccessBooking: (user, booking) => user.role === 'admin' || [booking.tenant_id, booking.owner_id].includes(Number(user.sub)),
  },
};
let server;
let url;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/payments', require('../../src/features/payments/payments.routes.js'));
  server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${server.address().port}/payments`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
for (const [role, sub] of [['tenant', 2], ['owner', 7], ['admin', 9]]) {
  test(`tracks the authenticated ${role} as payment submitter, ignoring a spoofed body role`, async () => {
    queries.length = 0;
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` }, body: JSON.stringify({ ...paymentBody, submitted_by_role: role === 'tenant' ? 'owner' : 'tenant' }) });
    if (role !== 'tenant') {
      assert.equal(response.status, 410);
      assert(!queries.some(query => query.sql.startsWith('INSERT')));
      return;
    }
    assert.equal(response.status, 201);
    assert.equal((await response.json()).submitted_by_role, role);
    const insert = queries.find(query => query.sql.startsWith('INSERT'));
    assert.match(insert.sql, /submitted_by_role/);
    if (role === 'tenant') assert.match(insert.sql, /'pending',NULL,'tenant'/);
    else assert.equal(insert.values[5], role);
  });
}
test('does not create a payment without access to the related booking', async () => {
  queries.length = 0;
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role: 'tenant', sub: 99 }, process.env.JWT_SECRET)}` }, body: JSON.stringify(paymentBody) });
  assert.equal(response.status, 400);
  assert(!queries.some(query => query.sql.startsWith('INSERT')));
});

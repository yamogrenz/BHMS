const assert = require('node:assert/strict');
const { test } = require('node:test');
const handler = require('../../src/features/bookings/owner-cancellations');
for (const role of ['owner', 'tenant', 'admin', 'guest']) {
  for (const status of ['pending', 'confirmed', 'checked_in', 'cancelled', 'completed']) {
    test(`${role} cannot cancel or terminate ${status} bookings through the retired endpoint`, async () => {
      let databaseAccess = 0;
      const db = { connect() { databaseAccess++; throw Error('Unexpected database access'); }, query() { databaseAccess++; throw Error('Unexpected database access'); } };
      let code, body;
      const res = { status(value) { code=value; return this; }, json(value) { body=value; return this; } };
      await handler(db)({ user:{ role,sub:7 }, body:{confirmCancellation:true,bookings:[{id:1,expectedStatus:status}]} },res);
      assert.equal(code, role === 'owner' ? 409 : 403);
      if (role === 'owner') assert.match(body.message,/Leases tab.*End lease/);
      assert.equal(databaseAccess,0);
    });
  }
}

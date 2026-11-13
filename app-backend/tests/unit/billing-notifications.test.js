const { test } = require('node:test');
const assert = require('node:assert/strict');
const { syncBillingNotifications } = require('../../src/features/system/billing-notifications');
test('billing notifications skip non-tenant accounts without accessing billing data', async () => {
  for (const role of ['owner', 'admin', 'guest'])
    await syncBillingNotifications(
      {
        query() {
          throw Error('Unexpected billing query');
        },
      },
      { sub: 7, role },
    );
});
test('utility notifications use tenant shares and stable charge keys, never room totals', async () => {
  const writes = [];
  const client = {
    async query(sql, values) {
      if (sql.includes('FROM leases')) return { rows: [] };
      if (sql.includes('FROM room_utility_charges')) {
        assert.deepEqual(values, [2]);
        return {
          rows: [
            {
              id: 19,
              electricity_cents: 20000,
              water_cents: 10000,
              billing_month: '2026-10',
              room_number: '101',
              property: 'Garden House',
            },
          ],
        };
      }
      writes.push({ sql, values });
      return { rows: [] };
    },
  };
  await syncBillingNotifications(client, { sub: 2, role: 'tenant' });
  const notification = writes.find((write) => write.sql.startsWith('INSERT')).values;
  assert.equal(notification[1], 'utility_bill:19');
  assert.equal(notification[2], 'utility_bill');
  assert(notification[4].includes('₱200.00'));
  assert(notification[4].includes('₱100.00'));
  assert.deepEqual(JSON.parse(notification[5]), { type: 'utility_bill', recordId: 19 });
  assert.deepEqual(writes.at(-1).values, [2, ['utility_bill:19']]);
});

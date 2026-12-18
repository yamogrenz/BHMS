const assert = require('node:assert/strict');
let read = new Set();
const month = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7);
const alerts = () => [
  {
    id: 501,
    message: 'Rent due today · Room 101 · Garden House',
    createdAt: new Date().toISOString(),
    tab: 'payments',
    read: read.has(501),
    target: { type: 'rent_due', recordId: 11, rentMonth: month },
  },
  {
    id: 502,
    message:
      'New electricity & water bill · Room 101 · Garden House · electricity ₱200.00 + water ₱100.00',
    createdAt: new Date().toISOString(),
    tab: 'payments',
    read: read.has(502),
    target: { type: 'utility_bill', recordId: 31 },
  },
];
function response(endpoint, request) {
  if (endpoint === '/api/notifications/read') {
    for (const id of JSON.parse(request.postData).ids) read.add(id);
    return { readIds: [...read] };
  }
  if (endpoint === '/api/notifications') return alerts();
  if (endpoint === '/api/payments/monthly-bills')
    return [{
      key: '7:' + month, owner_id: 7, month, total: '300.00',
      items: [{
        id: 'utility:31', type: 'utility', booking_id: 11, utility_charge_id: 31,
        room_number: '101', boarding_house_name: 'Garden House', month,
        amount: '300.00', status: 'unpaid', can_pay: true, tenant_count: 5,
        electricity_cents: 20000, water_cents: 10000,
        room_electricity_cents: 100000, room_water_cents: 50000,
      }],
    }];
  if (endpoint === '/api/payments/utilities')
    return [
      {
        id: 31,
        bill_id: 1,
        booking_id: 11,
        tenant_id: 2,
        tenant_name: 'Maria',
        room_number: '101',
        boarding_house_name: 'Garden House',
        billing_month: month,
        tenant_count: 5,
        amount: '300.00',
        electricity_cents: 20000,
        water_cents: 10000,
        room_electricity_cents: 100000,
        room_water_cents: 50000,
        payment_status: 'unpaid',
      },
    ];
  if (endpoint === '/api/payments/reminders')
    return [
      {
        id: '11:' + month,
        reminder_key: 'current-due-today',
        booking_id: 11,
        lease_id: 1,
        rent_month: month,
        due_date: month + '-31',
        days_until_due: 0,
        room_number: '101',
        boarding_house_name: 'Garden House',
        amount: 1500,
        remaining_amount: 1500,
        status: 'unpaid',
        can_pay: true,
        message: 'Rent due today · Room 101 · Garden House',
      },
    ];
  if (endpoint === '/api/payments/options')
    return [
      {
        booking_id: 11,
        room_number: '101',
        boarding_house_name: 'Garden House',
        monthly_rate: 1500,
        start_month: '2020-01',
        end_month: '2030-12',
      },
    ];
  if (endpoint === '/api/payments') return [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  read = new Set();
  setRole('tenant');
  let checks = 0;
  await evaluate(
    `localStorage.removeItem('bhms:tenant:2:activity-v1');localStorage.removeItem('bhms:tenant:2:sidebar-seen-v1');localStorage.setItem('bhms_token','billing-notifications');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: 2, role: 'tenant', full_name: 'Maria Tenant', email: 'tenant@example.test' }))});`,
  );
  await send('Page.navigate', { url: origin + '/dashboard' });
  await ready('.sidebar .users-nav-badge');
  const count = await evaluate(
    `(()=>{const item=[...document.querySelectorAll('.sidebar .nav-item')].find(item=>item.textContent.includes('Payments'));return item?.querySelector('.users-nav-badge')?.textContent.trim();})()`,
  );
  assert.equal(count, '2', 'One rent and one utility alert must produce two sidebar items');
  const click = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await click('[aria-label^="Open notifications,"]');
  await ready('.toolbar-alert-record');
  assert.equal(
    await evaluate('document.querySelectorAll(".toolbar-alert-record").length'),
    2,
    'Fallback rent reminder must not duplicate durable notification',
  );
  await check(`billing notifications bell ${width}x${height}`);
  checks++;
  await evaluate(
    `[...document.querySelectorAll('.toolbar-alert-record')].find(button=>button.textContent.includes('electricity')).click()`,
  );
  await ready('[data-charge-id="31"]');
  assert(await evaluate(`location.search.includes('tab=payments')`));
  assert(
    await evaluate(`document.activeElement.getAttribute('data-charge-id')==='31'`),
    'Utility notification must expand and focus the matching bill',
  );
  assert(read.has(502));
  await check(`billing notifications focused utility ${width}x${height}`);
  checks++;
  await click('[aria-label^="Open notifications,"]');
  await ready('.toolbar-alert-record');
  await evaluate(
    `[...document.querySelectorAll('.toolbar-alert-record')].find(button=>button.textContent.includes('Rent due')).click()`,
  );
  await ready('.payment-submission-card');
  assert(read.has(501));
  assert.equal(
    await evaluate(`document.querySelector('.payment-fields input[type=month]').value`),
    month,
  );
  await check(`billing rent payment ${width}x${height}`);
  checks++;
  await click('.payment-modal-close');
  if ([1440, 390, 320].includes(width)) await screenshot('payment-billing-workspace-' + width);
  console.log(
    `PASS ${width}x${height}: rent and utility bell alerts, exact sidebar count, read acknowledgments and bill navigation`,
  );
  return checks;
}
module.exports = { response, run };

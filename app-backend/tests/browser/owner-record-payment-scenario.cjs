const assert = require('node:assert/strict');
let writes = [],
  paid = false;
const lease = {
  booking_id: 11,
  tenant_name: 'Maria Tenant With A Longer Registered Name',
  tenant_email: 'tenant@example.test',
  room_number: '101',
  boarding_house_name: 'Garden House',
  monthly_rate: '1500.00',
  start_month: '2026-01',
  end_month: '2027-12',
};
function response(endpoint, request) {
  if (endpoint === '/api/payments/record') {
    if (request.method === 'POST') {
      const body = JSON.parse(request.postData);
      writes.push(body);
      paid = true;
      return { id: 91, payment_status: 'paid' };
    }
    return {
      leases: [lease],
      balances: paid
        ? [{ booking_id: 11, rent_month: '2026-10', paid: '1500.00', pending: false }]
        : [],
      utilities: [{ ...lease, id: 5, billing_month: '2026-10', amount: '300.00' }],
    };
  }
  if (endpoint === '/api/payments')
    return paid
      ? [
          {
            id: 91,
            ...lease,
            payment_status: 'paid',
            payment_for: 'rent',
            payment_method: 'cash',
            amount: '1500.00',
            rent_month: '2026-10',
            submitted_by_role: 'owner',
            created_at: new Date().toISOString(),
          },
        ]
      : [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  writes = [];
  paid = false;
  let checks = 0;
  setRole('owner');
  await evaluate(
    `localStorage.setItem('bhms_token','owner-record-payment');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: 7, role: 'owner', full_name: 'Alex Owner', email: 'owner@example.test' }))});`,
  );
  await send('Page.navigate', { url: origin + '/dashboard?tab=payments' });
  const click = async (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const input = async (selector, value, event = 'input') =>
    evaluate(
      `(()=>{const f=document.querySelector(${JSON.stringify(selector)});f.value=${JSON.stringify(value)};f.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`,
    );
  const layout = async (label) => {
    await check('record owner payment ' + label + ' ' + width + 'x' + height);
    checks++;
    assert(
      await evaluate(
        `(()=>{const d=document.querySelector('.owner-payment-dialog'),r=d.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`,
      ),
      'Payment form must fit the screen',
    );
    assert(
      await evaluate(`document.activeElement.closest('.owner-payment-dialog')!==null`),
      'Focus stays within the modal',
    );
  };
  await ready('.record-payment-trigger');
  await click('.record-payment-trigger');
  await ready('.owner-payment-dialog select[name="kind"]');
  await ready('.owner-payment-dialog select[name="tenant"] option[value="tenant@example.test"]');
  assert(await evaluate(`(()=>{const d=document.querySelector('.owner-payment-dialog');return d.querySelector('[name="tenant"]').value===''&&d.querySelector('[name="month"]').value===''&&d.querySelector('[name="month"]').disabled;})()`),'Tenant and month fields must be visible, with no selection');
  await input('.owner-payment-dialog select[name="tenant"]', 'tenant@example.test', 'change');
  assert(await evaluate(`(()=>{const d=document.querySelector('.owner-payment-dialog');return d.querySelector('[name="kind"]').value===''&&d.querySelector('[name="method"]').value===''&&!d.querySelector('.record-payment-summary')&&d.querySelector('.record-payment-submit').disabled;})()`),'Payment form must start without automatically selected payment information');
  await input('.owner-payment-dialog select[name="kind"]', 'rent', 'change');
  await input('.owner-payment-dialog select[name="method"]', 'cash', 'change');
  await ready('.owner-payment-dialog select[name="booking"] option[value="11"]');
  assert(await evaluate(`document.querySelector('.owner-payment-dialog select[name="booking"]').value===''`),'Owner must choose the tenant');
  await input('.owner-payment-dialog select[name="booking"]', '11', 'change');
  assert(await evaluate(`document.querySelector('.owner-payment-dialog select[name="month"]').value===''`),'Owner must choose the billing month');
  await input('.owner-payment-dialog select[name="month"]', '2026-10','change');
  await layout('cash form');
  assert(await evaluate(`document.querySelector('.record-payment-submit').disabled`));
  assert(
    await evaluate(`!document.querySelector('.owner-payment-dialog input[type="file"]')`),
    'Cash payments do not require an upload',
  );
  if (width <= 700) {
    await click('.owner-payment-dialog select[name="booking"]');
    await ready('.mobile-select-dialog[open]');
    await check('record owner payment tenant picker ' + width);
    checks++;
    await click('.mobile-select-option:last-child');
    await ready('.owner-payment-dialog[open]');
    await input('.owner-payment-dialog select[name="month"]', '2026-10','change');
  }
  await click('.owner-payment-dialog input[name="confirmed"]');
  await layout('ready to record');
  if ([1440, 390, 320].includes(width)) await screenshot('owner-record-payment-' + width);
  await click('.record-payment-submit');
  await ready('app-action-confirmation dialog[open]');
  assert.equal(writes.length,0);
  await check('record payment confirmation '+width+'x'+height);checks++;
  if([390,320].includes(width))await screenshot('record-payment-confirmation-'+width);
  await click('app-action-confirmation .action-cancel');
  await ready('body:not(:has(app-action-confirmation))');
  assert.equal(writes.length,0);
  await click('.record-payment-submit');await ready('app-action-confirmation dialog[open]');
  await click('app-action-confirmation .action-confirm');
  for (
    let i = 0;
    i < 80 && (await evaluate(`!!document.querySelector('.owner-payment-dialog[open]')`));
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(await evaluate(`!!document.querySelector('.owner-payment-dialog[open]')`), false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].paymentMethod, 'cash');
  assert.equal(writes[0].amount, '1500.00');
  assert.equal(writes[0].rentMonth, '2026-10');
  assert.equal(writes[0].proofImage, undefined);
  await click('.record-payment-trigger');
  await ready('.owner-payment-dialog select[name="kind"]');
  await ready('.owner-payment-dialog select[name="tenant"] option[value="tenant@example.test"]');
  await input('.owner-payment-dialog select[name="tenant"]', 'tenant@example.test', 'change');
  await input('.owner-payment-dialog select[name="kind"]', 'rent', 'change');
  await input('.owner-payment-dialog select[name="method"]', 'cash', 'change');
  await ready('.owner-payment-dialog select[name="booking"] option[value="11"]');
  await input('.owner-payment-dialog select[name="booking"]', '11', 'change');
  await input('.owner-payment-dialog select[name="month"]', '2026-10','change');
  assert(
    await evaluate(
      `document.querySelector('.record-payment-submit').disabled&&document.querySelector('.owner-payment-dialog').textContent.includes('already settled')`,
    ),
  );
  await input('.owner-payment-dialog select[name="kind"]', 'utility', 'change');
  assert(await evaluate(`document.querySelector('.owner-payment-dialog select[name="month"]').value===''`),'Utility invoices must not be selected automatically');
  await input('.owner-payment-dialog select[name="booking"]', '11', 'change');
  await input('.owner-payment-dialog select[name="month"]', '2026-10', 'change');
  await layout('utility bill');
  await click('.owner-payment-dialog input[name="confirmed"]');
  await click('.record-payment-submit');
  await ready('app-action-confirmation dialog[open]');assert.equal(writes.length,1);
  await click('app-action-confirmation .action-confirm');
  for (let i = 0; i < 80 && writes.length < 2; i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(writes[1].utilityChargeId, '5');
  assert.equal(writes[1].amount, '300.00');
  assert.equal(writes[1].paymentFor, 'utility');
  console.log(
    'PASS ' +
      width +
      'x' +
      height +
      ': cash payment, tenant picker, duplicate protection and utility payment',
  );
  return checks;
}
module.exports = { response, run };

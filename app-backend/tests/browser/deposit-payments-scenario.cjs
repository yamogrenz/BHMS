const assert = require('node:assert/strict');
let payments = [],
  writes = [],
  reviewed = 0;
const lease = {
  booking_id: 11,
  booking_reference: 'BK-DEPOSIT-11',
  tenant_name: 'Maria Tenant',
  tenant_email: 'tenant@example.test',
  room_number: '101',
  boarding_house_name: 'Garden House',
  monthly_rate: '1500.00',
  start_month: '2026-01',
  end_month: '2030-12',
};
const balance = () => ({
  ...lease,
  deposit_amount: '3000.00',
  amount: payments.length ? '0.00' : '3000.00',
  paid_amount: payments.some((p) => p.payment_status === 'paid') ? '3000.00' : '0.00',
  payment_status: payments[0]?.payment_status || 'unpaid',
  payment_id: payments[0]?.id || null,
  can_pay: !payments.length,
});
function response(endpoint, request) {
  if (endpoint === '/api/payments/deposits') return [balance()];
  if (endpoint === '/api/payments/deposits/11') return balance();
  if (
    ['/api/payments/deposits/11/receipt', '/api/payments/deposits/11/record'].includes(endpoint)
  ) {
    const body = JSON.parse(request.postData),
      owner = endpoint.endsWith('/record');
    writes.push(body);
    assert.equal(Number(body.amount), 3000);
    assert.equal(body.paymentFor, 'deposit');
    assert.equal(body.rentMonth, '');
    if (owner) assert.equal(body.receivedConfirmed, true);
    else assert(body.proofImage.startsWith('data:image/png;base64,'));
    const record = {
      ...lease,
      id: 91,
      amount: '3000.00',
      payment_for: 'deposit',
      payment_method: body.paymentMethod,
      payment_status: owner ? 'paid' : 'pending',
      submitted_by_role: owner ? 'owner' : 'tenant',
      rent_month: null,
      proof_image: owner ? null : body.proofImage,
      created_at: new Date().toISOString(),
    };
    payments = [record];
    return record;
  }
  if (endpoint === '/api/payments/91') {
    if (request.method === 'PUT') {
      assert.equal(JSON.parse(request.postData).receiptConfirmed, true);
      reviewed++;
      payments[0] = { ...payments[0], payment_status: 'paid', paid_at: new Date().toISOString() };
    }
    return payments[0];
  }
  if (endpoint === '/api/payments') return payments;
  if (endpoint === '/api/payments/record') return { leases: [lease], balances: [], utilities: [] };
  if (endpoint === '/api/payments/reminders') return [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  payments = [];
  writes = [];
  reviewed = 0;
  let checks = 0;
  const click = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const input = (selector, value) =>
    evaluate(
      `(()=>{const f=document.querySelector(${JSON.stringify(selector)});f.value=${JSON.stringify(value)};f.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  const visit = async (role) => {
    setRole(role);
    await evaluate(
      `localStorage.setItem('bhms_token','deposit-browser');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: role === 'tenant' ? 2 : 7, role, full_name: role === 'tenant' ? 'Maria Tenant' : 'Alex Owner', email: role + '@example.test' }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=payments' });
    await ready(role === 'tenant' ? '.tenant-payments-card' : '.owner-payments-card');
  };
  const layout = async (label, selector) => {
    if(selector==='.deposit-card')await evaluate(`document.querySelector('.deposit-card').scrollIntoView({block:'center'})`);
    await check(`deposit ${label} ${width}x${height}`);
    checks++;
    assert(
      await evaluate(
        `(()=>{const d=document.querySelector(${JSON.stringify(selector)}),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`,
      ),
      label + ' fits viewport',
    );
  };
  await visit('tenant');
  await ready('.pay-deposit');
  await layout('tenant balance', '.deposit-card');
  await click('.pay-deposit');
  await ready('.payment-flow-modal .receipt-upload');
  assert(
    await evaluate(
      `document.querySelector('#payment-flow-title').textContent.includes('deposit')&&!document.querySelector('.payment-form input[type="month"]')`,
    ),
    'Deposit form has no rent month',
  );
  await evaluate(
    `(()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=420;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,320,420);ctx.fillStyle='#123c35';ctx.fillText('Deposit receipt PHP 3000',30,55);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));const data=new DataTransfer();data.items.add(new File([bytes],'deposit.png',{type:'image/png'}));const f=document.querySelector('.receipt-upload');f.files=data.files;f.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await ready('.receipt-preview img');
  await layout('receipt form', '.payment-flow-modal');
  if ([1440, 390].includes(width)) await screenshot('deposit-submit-' + width);
  await click('.receipt-photo-open');
  await ready('.room-photo-viewer[open]');
  await click('.photo-viewer-close');
  await click('.payment-review-submit');
  await ready('.deposit-status[data-status="pending"]');
  assert.equal(writes.length, 1);
  assert(
    await evaluate(`!document.querySelector('.pay-deposit')`),
    'No duplicate pending submission',
  );
  await visit('owner');
  const record = '.owner-payment-record';
  await ready(record);
  await click(record);
  await ready('.payment-verify-trigger');
  assert(
    await evaluate(
      `document.querySelector('.payment-details-layout').textContent.includes('One-time room deposit')`,
    ),
  );
  await click('.payment-verify-trigger');
  await ready('.payment-review-dialog[open]');
  await layout('owner confirmation', '.payment-review-dialog');
  await click('.owner-receipt-consent input');
  await click('.payment-review-final');
  await ready('.payment-detail-heading[data-status="paid"]');
  assert.equal(reviewed, 1);
  assert(
    await evaluate(
      `!document.querySelector('.payment-review-dialog')&&!!document.querySelector('.payment-flow-modal')`,
    ),
  );
  await click('.payment-modal-close');
  await visit('tenant');
  await ready('.deposit-status[data-status="paid"]');
  assert(await evaluate(`!document.querySelector('.pay-deposit')`));
  payments = [];
  await visit('owner');
  await click('.record-payment-trigger');
  await ready('.owner-payment-dialog [name="tenant"] option[value="tenant@example.test"]');
  await input('[name="tenant"]', 'tenant@example.test');
  await input('[name="kind"]', 'deposit');
  await ready('.owner-payment-dialog [name="booking"] option[value="11"]');
  await input('[name="booking"]', '11');
  await input('[name="method"]', 'cash');
  await layout('owner cash', '.owner-payment-dialog');
  assert(await evaluate(`!document.querySelector('.owner-payment-dialog [name="month"]')`));
  await click('.record-payment-consent input');
  await click('.record-payment-submit');
  await ready('app-action-confirmation dialog[open]');
  await click('app-action-confirmation .action-confirm');
  await ready('.owner-payment-dialog:not([open])');
  assert.equal(writes.length, 2);
  assert.equal(payments[0].payment_method, 'cash');
  assert.equal(payments[0].payment_status, 'paid');
  console.log(
    `PASS ${width}x${height}: one-time deposit receipt, photo viewer, owner confirmation, duplicate protection and cash recording`,
  );
  return checks;
}
module.exports = { response, run };

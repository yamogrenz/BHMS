let billPhotos={};
const assert = require('node:assert/strict');
let issued = false,
  submitted = false,
  paid = false,
  writes = [],
  photo = '';
const tenants = [2, 3, 4].map((id, index) => ({
  tenant_id: id,
  lease_id: 20 + id,
  booking_id: 10 + id,
  tenant_name: ['Maria Tenant', 'Juan Tenant', 'Ana Tenant'][index],
}));
const charges = () =>
  issued
    ? tenants.map((tenant, index) => ({
        id: index + 1,
        bill_id: 1,
        electricity_receipt_url:billPhotos.electricity?'/api/payments/utilities/bills/1/photos/electricity':null,
        water_receipt_url:billPhotos.water?'/api/payments/utilities/bills/1/photos/water':null,
        ...tenant,
        room_number: '101',
        boarding_house_name: 'Garden House',
        billing_month: '2026-10',
        electricity_cents: [33334, 33333, 33333][index],
        water_cents: [16666, 16667, 16667][index],
        amount: '500.00',
        room_electricity_cents: 100000,
        room_water_cents: 50000,
        tenant_count: 3,
        payment_status: index === 0 ? (paid ? 'paid' : submitted ? 'pending' : 'unpaid') : 'unpaid',
        payment_id: index === 0 && submitted ? 91 : null,
        gcash_account_name: 'Alex Owner',
        gcash_number: '09171234567',
      }))
    : [];
const payment = () => ({
  id: 91,
  booking_id: 12,
  utility_charge_id: 1,
  amount: '500.00',
  payment_for: 'utility',
  payment_method: 'gcash',
  payment_status: paid ? 'paid' : 'pending',
  submitted_by_role: 'tenant',
  rent_month: '2026-10',
  proof_image: photo,
  room_number: '101',
  boarding_house_name: 'Garden House',
  tenant_name: 'Maria Tenant',
  tenant_email: 'tenant@example.test',
  created_at: '2026-10-31T03:00:00Z',
  paid_at: paid ? '2026-10-31T04:00:00Z' : null,
  utility_charge: { electricity_cents: 33334, water_cents: 16666, tenant_count: 3 },
});
function response(endpoint, request, role) {
  if (endpoint === '/api/payments/utilities/rooms')
    return [
      { id: 1, room_number: '101', boarding_house_name: 'Garden House', tenants },
      { id: 2, room_number: '102', boarding_house_name: 'Garden House', tenants: [] },
    ];
  if (endpoint === '/api/payments/utilities' && request.method === 'POST') {
    const body = JSON.parse(request.postData);
    assert.equal(Number(body.electricity), 1000);
    assert.equal(Number(body.water), 500);
    assert.deepEqual(body.expectedTenantIds, [2, 3, 4]);
    assert(body.photos?.electricity?.startsWith('data:image/'));assert(body.photos?.water?.startsWith('data:image/'));billPhotos=body.photos;
    issued = true;
    writes.push('issued');
    return { id: 1, tenant_count: 3 };
  }
  if(endpoint==='/api/payments/monthly-bills')return issued&&!paid?[{key:'7:account',owner_id:7,total:submitted?'0.00':'500.00',gcash_number:'09123456789',gcash_account_name:'Alex Owner',items:[{...charges()[0],id:'utility:1',utility_charge_id:1,type:'utility',month:'2026-10',amount:'500.00',status:submitted?'pending':'unpaid',can_pay:!submitted}]}]:[];
  if(endpoint==='/api/payments/monthly-bills/receipt'){const body=JSON.parse(request.postData);assert.deepEqual(body.itemIds,['utility:1']);assert.equal(body.amount,500);submitted=true;photo=body.proofImage;writes.push('receipt');return payment();}
  if (endpoint === '/api/payments/utilities')
    return role === 'tenant' ? charges().slice(0, 1) : charges();
  if (endpoint === '/api/payments/utilities/charges/1') return charges()[0];
  if (endpoint === '/api/payments/utilities/charges/1/receipt') {
    const body = JSON.parse(request.postData);
    assert.equal(body.paymentFor, 'utility');
    assert.equal(body.amount, 500);
    submitted = true;
    photo = body.proofImage;
    writes.push('receipt');
    return { id: 91 };
  }
  if (endpoint === '/api/payments/91' && request.method === 'PUT') {
    const body = JSON.parse(request.postData);
    assert.equal(body.receiptConfirmed, true);
    paid = true;
    writes.push('paid');
    return payment();
  }
  if (endpoint === '/api/payments/91') return payment();
  if (endpoint === '/api/payments') return submitted ? [payment()] : [];
  if (endpoint === '/api/payments/reminders') return [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  issued = submitted = paid = false;billPhotos={};
  writes = [];
  let checks = 0;
  const click = async (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const input = async (selector, value, type = 'input') =>
    evaluate(
      `(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event(${JSON.stringify(type)},{bubbles:true}));})()`,
    );
  const visit = async (role) => {
    setRole(role);
    await evaluate(
      `localStorage.setItem('bhms_token','utility-layout');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: role === 'owner' ? 7 : 2, role, full_name: role === 'owner' ? 'Alex Owner' : 'Maria Tenant', email: role + '@example.test' }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=payments' });
    if(role==='owner'){await ready('#utility-bills-tab');await click('#utility-bills-tab');}
    await ready(role==='owner'?'.utility-heading':'.monthly-balance');

  };
  const layout = async (label) => {
    await check(`utilities ${label} ${width}x${height}`);
    checks++;
    assert(
      await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
      'Page must not overflow horizontally',
    );
    const dialog = await evaluate(
      `(()=>{const d=document.querySelector('.utility-dialog,.utility-record-card');if(!d)return true;const r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`,
    );
    assert(dialog, 'Utility bill modal must fit screen');
  };
  await visit('owner');
  assert(await evaluate(`document.querySelector('.owner-payment-metrics').getBoundingClientRect().height<=90`),'Compact summary cards leave more room for records');
  await click('.utility-heading .utility-primary');
  await ready('.utility-dialog select option[value="1"]');
  await input('.utility-dialog select', '1', 'change');
  await input('.utility-dialog input[type="month"]', '2026-10');
  assert(
    await evaluate(`document.querySelector('.utility-dialog select option[value="2"]').disabled`),
    'Vacant room cannot issue a bill',
  );
  await input('.utility-dialog input[type="number"]', '1000');
  await input('.utility-dialog input[type="number"]:last-of-type', '1000'); // Select water precisely below.
  await evaluate(
    `(()=>{const field=document.querySelectorAll('.utility-dialog input[type="number"]')[1];field.value='500';field.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await evaluate(`(()=>{for(const [index,input] of [...document.querySelectorAll('.utility-photo-upload input[type=file]')].entries()){const canvas=document.createElement('canvas');canvas.width=240;canvas.height=320;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,240,320);ctx.fillStyle='black';ctx.font='16px sans-serif';ctx.fillText(index?'Water bill - PHP 500':'Electricity bill - PHP 1000',10,30);const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0)),data=new DataTransfer();data.items.add(new File([bytes],index?'water.png':'electricity.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
  await ready('.utility-photo-upload app-utility-bill-photo:nth-child(2) .photo-view');
  assert.equal(await evaluate(`document.querySelectorAll('.utility-photo-upload .photo-view img').length`),2);
  await click('.utility-photo-upload .photo-view');await ready('.utility-photo-viewer[open]');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await ready('body:not(:has(.utility-photo-viewer))');assert(await evaluate(`!!document.querySelector('.utility-dialog')`),'Closing a photo preview must preserve the bill draft');
  await layout('owner entry');
  if ([1440,390,320].includes(width)) await screenshot('owner-utility-entry-' + width);
  await click('.utility-dialog footer .utility-primary');
  await ready('.utility-issue');
  assert.equal(await evaluate(`document.querySelectorAll('.utility-split-table>div').length`), 4);
  assert(
    await evaluate(
      `document.querySelector('.utility-split-table').textContent.includes('₱500.00')`,
    ),
  );
  await layout('split review');
  if ([1440, 390, 320].includes(width)) await screenshot('utility-split-' + width);
  await click('.utility-issue');
  await ready('.utility-bill');
  assert.deepEqual(writes, ['issued']);
  if ([1440,390,320].includes(width)) await screenshot('owner-utility-record-list-' + width);
  await click('.utility-bill-trigger');
  await ready('.utility-record-card');
  assert(await evaluate(`document.activeElement.matches('.utility-record-close')`),'Utility details focus the close button when opened');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',modifiers:8,windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',modifiers:8,windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
  assert(await evaluate(`document.querySelector('.utility-record-card').contains(document.activeElement)`),'Keyboard focus stays inside the utility details');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
  assert(await evaluate(`document.activeElement.matches('.utility-record-close')`),'Keyboard focus wraps back to the close control');
  assert(await evaluate(`!document.querySelector('details.utility-bill') && !!document.querySelector('.utility-record-card .utility-person')`),'Utility bill records open in a separate details popup');
  await click('.utility-record-overlay');
  assert(await evaluate(`!!document.querySelector('.utility-record-card')`),'Clicking outside utility details must not close the bill');
  await ready('.utility-person');
  await ready('.utility-record-card .photo-view');await click('.utility-record-card .photo-view');await ready('.utility-photo-viewer[open]');await ready('.utility-photo-viewer img');assert(await evaluate(`document.querySelector('.utility-photo-viewer img').src.startsWith('blob:')`));await click('[aria-label="Close bill photo"]');await ready('body:not(:has(.utility-photo-viewer))');
  await layout('issued owner bill');
  if ([1440,390,320].includes(width)) await screenshot('owner-utility-bill-' + width);
  if ([390,320].includes(width)) {
    await evaluate(`document.querySelector('.utility-person').scrollIntoView({block:'center'})`);
    await screenshot('owner-utility-shares-' + width);
  }
  await visit('tenant');
  await ready('.pay-total-bill');await click('.invoice-lines-toggle');await ready('.invoice-line-copy .breakdown-button');await click('.invoice-line-copy .breakdown-button');await ready('.bill-receipts-toggle');await click('.bill-receipts-toggle');
  await ready('.owner-bill-receipts .photo-view');await click('.owner-bill-receipts .photo-view');await ready('.utility-photo-viewer[open]');await layout('tenant bill photo');if(width===390)await screenshot('utility-bill-photo-tenant-'+width);await click('[aria-label="Close bill photo"]');await ready('body:not(:has(.utility-photo-viewer))');
  await layout('tenant charges');
  await click('.pay-total-bill');
  await ready('.payment-flow-modal .receipt-upload');
  assert(await evaluate(`document.querySelector('.payment-flow-body').textContent.includes('500')`));
  await evaluate(
    `(()=>{const canvas=document.createElement('canvas');canvas.width=300;canvas.height=400;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,300,400);ctx.fillStyle='black';ctx.font='18px sans-serif';ctx.fillText('Utilities - PHP 500',20,40);const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0)),data=new DataTransfer();data.items.add(new File([bytes],'utilities.png',{type:'image/png'}));const field=document.querySelector('.receipt-upload');field.files=data.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await ready('.receipt-preview img');
  await layout('utility receipt');
  await click('.payment-review-submit');
  await ready('.invoice-pill[data-status="pending"]');
  assert.deepEqual(writes, ['issued', 'receipt']);
  await visit('owner');
  await ready('.utility-bill');
  await click('.utility-bill-trigger');
  await ready('.utility-record-card');
  await ready('.utility-person button');
  await click('.utility-person button');
  await ready('.payment-verify-trigger');
  assert(await evaluate(`document.querySelector('.utility-record-overlay').hasAttribute('inert')`),'The parent utility details must be inactive while reviewing a payment');
  assert(
    await evaluate(
      `document.querySelector('.payment-flow-body').textContent.includes('Electricity & water')`,
    ),
  );
  await click('.payment-verify-trigger');
  await ready('.payment-review-dialog[open]');
  assert(
    await evaluate(
      `document.querySelector('#payment-review-title').textContent.includes('utilities')`,
    ),
  );
  await evaluate(
    `(()=>{const f=document.querySelector('.owner-receipt-consent input');f.checked=true;f.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await ready('.payment-review-final:not(:disabled)');
  await click('.payment-review-final');
  await ready('.payment-details-card .badge[data-status="paid"]');
  assert.deepEqual(writes, ['issued', 'receipt', 'paid']);
  await click('.payment-modal-close');
  await ready('.utility-record-card:not([inert]) .utility-status[data-status="paid"]');
  assert(await evaluate(`!document.querySelector('.utility-record-overlay').hasAttribute('inert')`),'Closing a receipt returns to the same utility bill');
  await click('.utility-record-close');
  assert(await evaluate(`!document.querySelector('.utility-record-card') && document.activeElement.matches('.utility-bill-trigger')`),'Closing utility details restores focus to its record');
  await visit('tenant');
  await ready('.payment-status[data-status="paid"]');
  await evaluate(`[...document.querySelectorAll('tr.clickable-row,.tenant-payment-record')].find(el=>el.getClientRects().length).click()`);await ready('.payment-detail-heading');await ready('.bill-receipts-toggle');await click('.bill-receipts-toggle');await ready('.owner-bill-receipts .photo-view');await click('.owner-bill-receipts .photo-view');await ready('.utility-photo-viewer[open]');await click('[aria-label="Close bill photo"]');await ready('body:not(:has(.utility-photo-viewer))');
  await layout('paid tenant charges');
  if ([1440, 390, 320].includes(width)) await screenshot('utility-paid-' + width);
  console.log(
    `PASS ${width}x${height}: owner equal split, tenant utility receipt, owner confirmation and paid charge`,
  );
  return checks;
}
function photoResponse(request){const match=/^\/api\/payments\/utilities\/bills\/1\/photos\/(electricity|water)$/.exec(new URL(request.url).pathname);if(request.method!=='GET'||!match)return null;assert(Object.keys(request.headers).some(key=>key.toLowerCase()==='authorization'));const data=billPhotos[match[1]];assert(data);return {mime:data.slice(5,data.indexOf(';')),body:data.split(',')[1]};}
module.exports = { response, run, photoResponse };

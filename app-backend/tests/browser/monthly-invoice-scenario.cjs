const assert = require('node:assert/strict');
let rows = [],
  writes = [];
let settledDepositDue = false;
const base = {
  tenant_name: 'Maria Tenant',
  tenant_email: 'tenant@example.test',
  submitted_by_role: 'tenant',
  payment_method: 'gcash',
  created_at: '2026-11-01T01:00:00Z',
  boarding_house_name: 'Garden House',
  rent_month: '2026-11',
};
const items = [
  {
    id: 'rent:11:2026-11',
    type: 'rent',
    booking_id: 11,
    room_number: '106',
    boarding_house_name: 'Garden House',
    month: '2026-11',
    amount: '1500.00',
    status: 'due_today',
    can_pay: true,
  },
  {
    id: 'utility:51',
    type: 'utility',
    booking_id: 12,
    utility_charge_id: 51,
    room_number: '101',
    boarding_house_name: 'Garden House',
    month: '2026-10',
    amount: '500.00',
    status: 'unpaid',
    can_pay: true,
    electricity_cents: 20000,
    water_cents: 30000,
    tenant_count: 3,
  },
];
function invoices() {
  if (settledDepositDue) return [];
  if (rows[0]?.payment_status === 'paid') return [];
  return [
    {
      key: '7:account',
      owner_id: 7,
      gcash_account_name: 'Alex Owner',
      gcash_number: '09123456789',
      total: rows.length ? '0.00' : '2000.00',
      items: items.map((i) =>
        rows.length ? { ...i, status: 'pending', can_pay: false, payment_id: 91 } : i,
      ),
    },
  ];
}
function detail() {
  return { ...rows[0], id: 91, amount: '2000.00', payment_for: 'combined', allocations: rows };
}
function response(endpoint, request) {
  if (endpoint === '/api/payments/monthly-bills') return invoices();
  if (endpoint === '/api/payments/deposits')
    return [
      {
        booking_id: 11,
        room_number: settledDepositDue ? '102' : '106',
        boarding_house_name: 'Garden House',
        deposit_amount: settledDepositDue ? '2000.00' : '1500.00',
        amount: settledDepositDue ? '2000.00' : '0.00',
        paid_amount: settledDepositDue ? '0.00' : '1500.00',
        payment_status: settledDepositDue ? 'unpaid' : 'paid',
        payment_id: settledDepositDue ? null : 81,
        can_pay: settledDepositDue,
      },
    ];
  if (endpoint === '/api/payments/monthly-bills/receipt') {
    const body = JSON.parse(request.postData);
    writes.push(body);
    assert.deepEqual(body.itemIds, ['rent:11:2026-11', 'utility:51']);
    assert.equal(body.amount, 2000);
    rows = items.map((item, i) => ({
      ...base,
      id: 91 + i,
      booking_id: item.booking_id,
      room_number: item.room_number,
      amount: item.amount,
      payment_for: item.type,
      payment_status: 'pending',
      receipt_group_id: '00000000-0000-4000-8000-000000000001',
      proof_image: i === 0 ? body.proofImage : null,
    }));
    return detail();
  }
  if (endpoint === '/api/payments') return rows;
  if (['/api/payments/91', '/api/payments/92'].includes(endpoint)) {
    if (request.method === 'PUT') {
      assert.equal(JSON.parse(request.postData).receiptConfirmed, true);
      rows = rows.map((row) => ({
        ...row,
        payment_status: 'paid',
        paid_at: '2026-11-01T02:00:00Z',
      }));
    }
    return detail();
  }
  if (endpoint === '/api/payments/reminders') return [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  rows = [];
  writes = [];
  settledDepositDue = false;
  let checks = 0;
  const click = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const visit = async (role) => {
    setRole(role);
    await evaluate(
      `localStorage.setItem('bhms_token','monthly-invoice');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: role === 'tenant' ? 2 : 7, role, full_name: 'Maria Tenant', email: role + '@example.test' }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=payments' });
    await ready(role === 'tenant' ? '.monthly-balance' : '.owner-payment-record');
  };
  const layout = async (label, modal) => {
    await check(`monthly invoice ${label} ${width}x${height}`);
    checks++;
    assert(
      await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),
      'Page must not overflow horizontally',
    );
    if (modal)
      assert(
        await evaluate(
          `(()=>{const d=document.querySelector(${JSON.stringify(modal)}),r=d.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`,
        ),
        'Modal fits screen',
      );
  };
  await visit('tenant');
  await ready('.pay-total-bill');
  assert(
    await evaluate(
      `(()=>{const card=document.querySelector('.monthly-balance');return card.textContent.includes('Room 106')&&card.textContent.includes('Room 101')&&card.textContent.includes('200.00')&&card.textContent.includes('300.00')&&document.querySelectorAll('.pay-total-bill').length===1&&!document.querySelector('.pay-room-fee')})()`,
    ),
  );
  assert(
    await evaluate(
      `document.querySelector('.deposit-card summary').textContent.includes('Held asset')&&!document.querySelector('.deposit-card').open`,
    ),
  );
  await layout('overview');
  if ([1440, 390, 320].includes(width)) await screenshot('monthly-invoice-' + width);
  if (width <= 700) {
    assert(await evaluate("getComputedStyle(document.querySelector('.invoice-lines')).display==='none'"));
    await click('.invoice-lines-toggle');
    assert(await evaluate("document.querySelector('.invoice-lines-toggle').getAttribute('aria-expanded')==='true' && getComputedStyle(document.querySelector('.invoice-lines')).display!=='none'"));
  }
  await click('.invoice-line-copy .breakdown-button');
  await ready('.invoice-breakdown');
  assert(
    await evaluate(
      `document.querySelector('.invoice-breakdown').textContent.includes('3 active tenants')`,
    ),
  );
  await click('.pay-total-bill');
  await ready('.payment-flow-modal .receipt-upload');
  assert(
    await evaluate(
      `document.querySelector('.monthly-submit-items').textContent.includes('Included bills')&&!document.querySelector('.payment-form input[type="month"]')&&document.querySelector('.room-fee').textContent.includes('2,000.00')`,
    ),
  );
  await evaluate(
    `(()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,320,240);ctx.fillStyle='#123c35';ctx.fillText('Monthly rent and utilities PHP 2000',20,50);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0)),data=new DataTransfer();data.items.add(new File([bytes],'monthly-bill.png',{type:'image/png'}));const input=document.querySelector('.receipt-upload');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await ready('.receipt-preview img');
  await layout('receipt upload', '.payment-flow-modal');
  await click('.receipt-photo-open');
  await ready('.room-photo-viewer[open]');
  await click('.photo-viewer-close');
  await click('.payment-review-submit');
  await ready('.invoice-pill[data-status="pending"]');
  assert.equal(writes.length, 1);
  assert(await evaluate(`document.querySelector('.pay-total-bill').disabled`));
  const history =
    width <= 700
      ? '.tenant-payment-mobile-list .tenant-payment-record'
      : '.tenant-payment-desktop tbody .clickable-row';
  await ready(history);
  assert(
    await evaluate(
      `document.querySelectorAll(${JSON.stringify(history)}).length===1&&document.querySelector(${JSON.stringify(history)}).textContent.includes('2,000.00')`,
    ),
    'One history receipt includes both allocations',
  );
  await click(history);
  await ready('.tenant-payment-details .payment-receipt');
  await layout('tenant pending payment details', '.tenant-payment-details');
  const detailLayout=await evaluate(`(()=>{const card=document.querySelector('.tenant-payment-details'),close=card.querySelector('.payment-modal-close').getBoundingClientRect();return {width:card.clientWidth,header:getComputedStyle(card.querySelector('header')).backgroundImage,badges:card.querySelectorAll('.badge').length,awaiting:!!card.querySelector('.tenant-payment-awaiting'),referencesOpen:card.querySelector('.tenant-payment-references').open,historyOpen:card.querySelector('.payment-history').open,closeWidth:close.width,closeHeight:close.height};})()`);
  if([1920,390,320].includes(width)) await screenshot('tenant-payment-record-'+width);
  assert(detailLayout.width<=840&&detailLayout.header.includes('gradient')&&detailLayout.badges===1&&detailLayout.awaiting&&!detailLayout.referencesOpen&&!detailLayout.historyOpen&&detailLayout.closeWidth>=44&&detailLayout.closeHeight>=44,'Tenant records must highlight payment status, keep references and history compact, and provide a tappable close action: '+JSON.stringify(detailLayout));
  if([1920,390,320].includes(width)) await screenshot('tenant-payment-record-'+width);
  await click('.tenant-payment-references>summary');
  assert(await evaluate(`document.querySelector('.tenant-payment-references').open&&document.querySelector('.tenant-payment-references').textContent.includes('Booking reference')`),'Full payment and booking references remain available');
  await click('.payment-history>summary');
  assert(await evaluate(`document.querySelector('.payment-history').open&&document.querySelector('.payment-history').textContent.includes('Receipt submitted')`),'Payment timeline expands to show the submission history');
  await evaluate(`document.querySelector('.payment-receipt .receipt-photo-open').click()`);
  await ready('.room-photo-viewer[open]');
  await click('.photo-viewer-close');
  await click('.payment-modal-close');
  await visit('owner');
  await click('.owner-payment-record');
  await ready('.payment-verify-trigger');
  assert(
    await evaluate(
      `document.querySelector('.monthly-submit-items').textContent.includes('Receipt breakdown')&&document.querySelector('.payment-detail-heading').textContent.includes('2,000.00')`,
    ),
  );
  await layout('owner details', '.payment-flow-modal');
  await click('.payment-verify-trigger');
  await ready('.payment-review-dialog[open]');
  await click('.owner-receipt-consent input');
  await click('.payment-review-final');
  await ready('.payment-detail-heading [data-status="paid"]');
  assert(rows.every((p) => p.payment_status === 'paid'));
  await visit('tenant');
  await ready('.invoice-empty');
  await layout('paid');
  assert(
    await evaluate(`document.querySelector('.invoice-empty').textContent.includes('up to date')`),
  );
  // Settled monthly bills with an unpaid deposit matches the reported crowded state.
  settledDepositDue = true;
  rows = [
    { ...base, id: 91, booking_id: 11, room_number: '102', amount: '2000.00', payment_for: 'rent', payment_status: 'paid' },
    { ...base, id: 92, booking_id: 12, room_number: '101', amount: '1500.00', payment_for: 'rent', payment_status: 'paid' },
  ];
  await visit('tenant');
  await ready('.deposit-due');
  await ready(history);
  await layout('settled rent and deposit due');
  assert(await evaluate("!document.querySelector('.deposit-card').open && document.querySelector('.deposit-due').textContent.includes('Deposit due')"));
  if (width >= 1100) {
    assert(await evaluate("Math.abs(document.querySelector('.monthly-balance').getBoundingClientRect().top-document.querySelector('.deposit-card').getBoundingClientRect().top)<2"), 'Desktop bill and deposit summaries align');
  }
  if (width >= 701 && height > 740) {
    assert(await evaluate("(()=>{const c=document.querySelector('.tenant-payments-card'),h=document.querySelector('.tenant-payment-records');return c.scrollHeight<=c.clientHeight+1 && h.clientHeight>250})()"), 'History fills remaining space without a second outer scrollbar');
  }
  if ([1440, 390, 320].includes(width)) await screenshot('tenant-payments-clean-' + width);
  await click('.deposit-card summary');
  assert(await evaluate("document.querySelector('.deposit-card').open && document.querySelector('.pay-deposit').textContent.includes('Submit deposit receipt')"));
  await click('.deposit-card summary');
  assert(await evaluate("(()=>{const header=document.querySelector('.payment-history-heading'),icons=header.querySelector('.payment-history-tools'),r=icons.getBoundingClientRect(),h=header.getBoundingClientRect();return r.width<=100 && r.width>0 && r.right<=h.right && r.top>=h.top && r.bottom<=h.bottom && getComputedStyle(header.querySelector('.filter-panel')).display==='none';})()"), 'Only compact icons occupy the top-right of the history header');
  {
    await click('.filter-summary');
    await ready('.filter-panel[role="dialog"]');
    await layout('history filter controls', '.filter-panel[role="dialog"]');
    assert(await evaluate("document.activeElement === document.querySelector('.tenant-payment-filters select')"), 'Filter icon focuses the status choices');
    assert(await evaluate("!document.querySelector('.filter-panel input')"), 'Filter panel contains no search field');
    if ([1440, 390, 320].includes(width)) await screenshot('payment-status-only-' + width);
    await click('.filter-close');
    await click('.payment-search-toggle');
    await ready('.payment-history-search');
    await layout('inline history search');
    assert(await evaluate("!document.querySelector('.filter-panel[role=dialog]') && document.activeElement === document.querySelector('.payment-history-search')"), 'Search icon focuses an inline input without opening a dialog');
    assert(await evaluate("(()=>{const input=document.querySelector('.payment-history-search').getBoundingClientRect(),icon=document.querySelector('.payment-search-toggle').getBoundingClientRect(),header=document.querySelector('.payment-history-heading').getBoundingClientRect();return input.right<=icon.left && input.left>=header.left && input.top>=header.top && input.bottom<=header.bottom && input.width>=120;})()"), 'Search input fits to the left of the search icon');
    if ([1440, 390, 320].includes(width)) await screenshot('payment-inline-search-' + width);
    await evaluate("(()=>{const s=document.querySelector('.payment-history-search');s.value='102';s.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert(await evaluate("document.querySelectorAll(" + JSON.stringify(history) + ").length===1 && document.querySelector(" + JSON.stringify(history) + ").textContent.includes('Room 102')"), 'On-demand search filters receipts');
    await click('.payment-search-toggle');
    assert(await evaluate("!document.querySelector('.payment-history-search') && document.querySelector('.payment-search-toggle').classList.contains('is-active') && !document.querySelector('.filter-summary').classList.contains('has-active-filters')"), 'Search retains its query and has its own active indicator');
    await click('.filter-summary');
    await ready('.filter-panel[role="dialog"]');
    await evaluate("(()=>{const select=document.querySelector('.tenant-payment-filters select');select.value='pending';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
    assert(await evaluate("document.querySelector('.filter-summary').classList.contains('has-active-filters')"), 'Status filter has an independent active indicator');
    await click('.filter-reset');
    await click('.filter-show-results');
    assert(await evaluate("!document.querySelector('.filter-summary').classList.contains('has-active-filters')"), 'Reset clears the active-filter indicator');
    assert(await evaluate("document.querySelectorAll(" + JSON.stringify(history) + ").length===1"), 'Resetting status does not clear the separate search query');
    await click('.payment-search-toggle');
    await ready('.payment-history-search');
    assert(await evaluate("document.querySelector('.payment-history-search').value==='102'"));
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    assert(await evaluate("!document.querySelector('.payment-history-search') && document.activeElement===document.querySelector('.payment-search-toggle')"), 'Escape collapses inline search and restores icon focus');
  }
  rows = Array.from({ length: 24 }, (_, index) => ({ ...rows[index % 2], id: 200 + index }));
  await visit('tenant');
  await ready(history);
  await layout('long payment history');
  assert(await evaluate("document.querySelectorAll('.tenant-payment-record').length===24"));
  const historyScrolls = await evaluate("(()=>{const card=document.querySelector('.tenant-payments-card'),list=document.querySelector('.tenant-payment-records');if(innerWidth>700 && innerHeight>740){list.scrollTop=list.scrollHeight;return list.scrollTop>0 && card.scrollHeight<=card.clientHeight+1;}card.scrollTop=card.scrollHeight;return card.scrollTop>0 && getComputedStyle(list).overflowY==='visible';})()");
  assert(historyScrolls, 'Long histories use the record scroller on desktop and a single content scroller on smaller screens');
  let declinedNoteColor;
  for(const status of ['failed','refunded']) {
    rows=[{...base,id:91,booking_id:11,room_number:'102',amount:'2000.00',payment_for:'rent',payment_status:status,review_note:status==='failed'?'Please provide a clearer receipt.':'Refund documented by the property owner.'}];
    await visit('tenant');await ready(history);await click(history);await ready('.tenant-payment-details .payment-review-note');
    await layout('tenant '+status+' payment details','.tenant-payment-details');
    assert(await evaluate(`(()=>{const card=document.querySelector('.tenant-payment-details'),note=card.querySelector('.payment-review-note');return card.querySelector('.payment-detail-heading').dataset.status===${JSON.stringify(status)}&&note.getBoundingClientRect().top<card.querySelector('.payment-details-layout').getBoundingClientRect().top;})()`),'Review notes must appear before the receipt facts for '+status+' payments');
    const noteColor=await evaluate(`getComputedStyle(document.querySelector('.tenant-payment-details .payment-review-note')).backgroundColor`);
    if(status==='failed')declinedNoteColor=noteColor;else assert.notEqual(noteColor,declinedNoteColor,'Refund notes must use a different tone from declined-receipt warnings');
    if([1920,390].includes(width))await screenshot('tenant-payment-'+status+'-'+width);
    await click('.payment-modal-close');
  }
  console.log(
    `PASS ${width}x${height}: itemized monthly bill, one receipt, owner approval, grouped history and separate held deposit`,
  );
  return checks;
}
module.exports = { response, run };

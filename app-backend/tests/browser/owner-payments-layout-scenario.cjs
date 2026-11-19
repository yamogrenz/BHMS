const assert = require('node:assert/strict');
const tenantScenario = require('./tenant-payments-layout-scenario.cjs');
function response(endpoint, request, photo) {
  const records = tenantScenario.response('/api/payments', request, photo);
  records[0].tenant_name = 'Alex Tenant With A Longer Registered Name';
  records.forEach((record,index)=>{if(index>=8)record.payment_for='utility';});
  if(endpoint==='/api/payments/utilities')return records.slice(8,10).map((record,index)=>({id:index+1,bill_id:index+1,booking_id:record.booking_id,tenant_id:index+2,tenant_name:record.tenant_name,room_number:record.room_number,boarding_house_name:record.boarding_house_name,billing_month:'2026-10',created_at:record.created_at,tenant_count:1,amount:'300.00',electricity_cents:20000,water_cents:10000,room_electricity_cents:20000,room_water_cents:10000,payment_status:record.payment_status,payment_id:record.id}));
  if (endpoint === '/api/payments') return records;
  if (/^\/api\/payments\/\d+$/.test(endpoint)) return records.find(p => p.id === Number(endpoint.split('/').at(-1)));
  return [];
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  let checks = 0;
  setRole('owner');
  await evaluate(`localStorage.setItem('bhms_token','owner-payment-layout');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:7,role:'owner',full_name:'Alex Owner',email:'owner@example.test'}))});`);
  await send('Page.navigate', { url:origin + '/dashboard?tab=payments' });
  const mobile = width <= 700, list = '.owner-history-panel .owner-payment-record-list', record = '.owner-history-panel .owner-payment-record';
  async function click(selector) { await ready(selector); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); }
  async function layout(label) { await check(`owner payments ${label} ${width}x${height}`); checks++; }
  await ready(record);
  if(process.argv.includes('--confirmation-checks-only')) {
    await click(record);await ready('.payment-verify-trigger');
    for(const action of ['paid','failed']) {
      await click(action==='paid'?'.payment-verify-trigger':'.payment-decline-trigger');await ready('.payment-review-dialog[open]');
      assert(await evaluate(`(()=>{const d=document.querySelector('.payment-review-dialog'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return d.classList.contains('confirmation-card')&&d.matches(':modal')&&r.width<=420&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1&&f.top>=r.top&&f.bottom<=r.bottom+1&&[...d.querySelectorAll('footer button')].every(b=>b.getBoundingClientRect().height>=44)&&d.querySelector('.payment-review-amount strong').textContent.trim().length>0;})()`),'Payment confirmation must be compact with the amount and fixed actions visible');
      assert(await evaluate(`document.querySelector('.payment-review-final').disabled`),'Payment confirmation preserves required receipt/reason checks');
      if(action==='paid')await click('.owner-receipt-consent input');
      else await evaluate(`(()=>{const f=document.querySelector('#payment-review-note');f.value='Please send a clear receipt photo.';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await ready('.payment-review-final:not(:disabled)');
      await check('compact payment '+action+' '+width+'x'+height);checks++;
      if([1920,390,320].includes(width))await screenshot('uniform-payment-'+action+'-'+width);
      await click('.payment-confirm-cancel');await ready('.payment-verify-trigger');
    }
    await click('.payment-modal-close');
    await click('.gcash-settings-trigger');await ready('.payment-form input');
    await evaluate(`(()=>{const inputs=document.querySelectorAll('.payment-form input');for(const [i,value] of ['Garden Owner','09171234567'].entries()){inputs[i].value=value;inputs[i].dispatchEvent(new Event('input',{bubbles:true}));}})()`);
    await click('.receiving-account-save');await ready('.payment-confirmation');
    assert(await evaluate(`document.querySelector('.payment-confirmation').classList.contains('confirmation-card')`));
    await check('compact receiving account confirmation '+width+'x'+height);checks++;
    await click('.payment-confirm-cancel');await click('.payment-modal-close');await ready('.editor-confirmation.is-discard[open]');
    assert(await evaluate(`(()=>{const d=document.querySelector('.editor-confirmation.is-discard');return d.classList.contains('confirmation-card')&&d.getBoundingClientRect().width<=380&&d.querySelector('.editor-keep-editing')===document.activeElement;})()`));
    await check('compact receiving account discard '+width+'x'+height);checks++;
    if([1920,390,320].includes(width))await screenshot('uniform-discard-'+width);
    await click('.editor-keep-editing');await ready('.payment-modal-close');
    await click('.payment-modal-close');await ready('.editor-confirmation.is-discard[open]');await click('.editor-confirm-action');
    console.log(`PASS compact payment, receiving account and discard confirmations ${width}x${height}`);
    return checks;
  }
  assert(await evaluate(`!document.querySelector('.owner-history-panel .owner-history-status button')`),'Payment records must open through the row without a separate review button');
  assert(await evaluate(`(()=>{const history=document.querySelector('.owner-history-panel'),bills=document.querySelector('.owner-bills-panel'),r=history.getBoundingClientRect(),container=document.querySelector('.owner-payment-columns').getBoundingClientRect();return !history.hidden&&bills.hidden&&Math.abs(r.width-container.width)<3;})()`),'History must use the full width with utility billing in a separate tab');
  assert(await evaluate(`document.querySelector('.owner-payment-record').textContent.includes('Pending verification')&&document.querySelectorAll('.owner-payment-record').length===12`),'Pending payments appear first and rent/utility receipts share history');
  await click('.metric-review');
  assert(await evaluate(`Array.from(document.querySelectorAll('.owner-payment-record')).every(el=>el.textContent.includes('Pending verification'))`),'Summary must open the pending review queue');
  await click('.owner-payments-card .filter-summary');await ready('.filter-panel');
  await evaluate(`(()=>{const status=document.querySelector('.filter-panel [name="payment-status"]');status.value='all';status.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click('.filter-show-results');
  await layout('records');
  const dimensions=await evaluate(`(()=>{const r=document.querySelector('${list}');return {height:r.clientHeight,width:r.clientWidth,pageWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth};})()`);
  assert(dimensions.height>=100&&dimensions.width>0&&dimensions.pageWidth<=dimensions.viewportWidth,JSON.stringify({width,height,...dimensions}));
  const tabDimensions=await evaluate(`(()=>{const el=document.querySelector('.owner-payment-tabs'),b=el.querySelector('button'),s=getComputedStyle(b);return {height:el.getBoundingClientRect().height,button:b.getBoundingClientRect().height,padding:s.padding,min:s.minHeight,line:s.lineHeight};})()`);
  assert(tabDimensions.height<=38,'Payment workspace tabs must remain compact: '+JSON.stringify({width,...tabDimensions}));
  if (mobile) {
    assert(await evaluate(`(()=>{const r=document.querySelector('.owner-payment-record');return r.scrollWidth<=r.clientWidth+1&&r.textContent.includes('Pending verification');})()`), 'Phone cards must show status without sideways scrolling');
    assert(await evaluate(`(()=>{const r=document.querySelector('.owner-payment-record');return r.getBoundingClientRect().height<=112&&getComputedStyle(r.querySelector('.owner-history-period')).display!=='none';})()`),'Phone records must show the billing month within a compact row');
  }
  if ([1440,390,320].includes(width)) await screenshot(`owner-payments-records-${width}`);
  await click(record); await ready('.payment-details-card'); await layout('details');
  assert(await evaluate(`document.querySelector('.payment-detail-grid').textContent.includes('REFERENCE')`));
  if ([1440,390,320].includes(width)) await screenshot(`owner-payments-details-${width}`);
  await click('.payment-verify-trigger'); await ready('.payment-review-dialog[open]'); await layout('confirmation');
  assert(await evaluate(`document.querySelector('.payment-review-final').disabled`)); await click('.payment-confirm-cancel'); await click('.payment-modal-close');
  await evaluate(`document.querySelector('.owner-payment-record:has([data-status="paid"])').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
  await ready('.payment-details-card');
  assert(await evaluate(`document.querySelector('.payment-details-card').textContent.includes('Paid')`),'Paid records must open their full details with Enter');
  await click('.payment-modal-close');
  await evaluate(`document.querySelector('.owner-payment-record:has([data-status="failed"])').dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}))`);
  await ready('.payment-details-card');
  assert(await evaluate(`/declined/i.test(document.querySelector('.payment-details-card').textContent)`),'Declined records must open their full details with Space');
  await click('.payment-modal-close');
  await click('.owner-payments-card .filter-summary'); await ready('.filter-panel'); await layout('filter sheet');
  assert(await evaluate(`(()=>{const d=document.querySelector('.filter-panel'),r=d.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`),'Filter sheet must fit the viewport');
  await evaluate(`(()=>{const method=document.querySelector('.filter-panel [name="payment-method"]');method.value='cash';method.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click('.filter-show-results');
  await ready('.owner-history-panel .owner-payment-empty'); await layout('empty');
  await click('.owner-payments-card .filter-summary'); await click('.filter-reset'); await click('.filter-show-results');
  await ready(record);
  await click('.owner-payments-card .filter-summary');await ready('.filter-panel');
  await evaluate(`(()=>{const field=[...document.querySelectorAll('.payment-filter-choices label')].find(label=>label.textContent.includes('Payment type')).querySelector('select');field.value='utility';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click('.filter-show-results');
  assert(await evaluate(`document.querySelectorAll('.owner-payment-record').length===4&&Array.from(document.querySelectorAll('.owner-history-kind strong')).every(el=>el.textContent.trim()==='Utility')`),'Payment type must filter utility payments');
  await click('.owner-payments-card .filter-summary');await click('.filter-reset');await click('.filter-show-results');
  await click('.owner-payments-card .filter-search-button');await ready('.filter-inline-input');
  await evaluate(`(()=>{const input=document.querySelector('.filter-inline-input');input.value='no-such-tenant';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);await ready('.owner-payment-empty');
  await evaluate(`(()=>{const input=document.querySelector('.filter-inline-input');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await click('.owner-payments-card .filter-search-button');
  await click('#utility-bills-tab');await ready('#utility-bills-panel .utility-bill');await layout('utility bills');
  assert(await evaluate(`document.querySelector('#payment-history-panel').hidden&&!document.querySelector('#utility-bills-panel').hidden&&!document.querySelector('#utility-bills-panel .utility-toggle')`),'Utility billing is a full-width view with no redundant collapse button');
  if([1440,390,320].includes(width))await screenshot('owner-payment-bills-'+width);
  await evaluate(`document.querySelector('#utility-bills-tab').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);
  await ready('#payment-history-tab[aria-selected="true"]:focus');
  assert(await evaluate(`document.querySelector('#payment-history-tab').getAttribute('aria-selected')==='true'&&document.activeElement.id==='payment-history-tab'`),'Tabs support keyboard navigation and focus');
  await click('.gcash-settings-trigger'); await ready('.payment-flow-modal'); await layout('receiving details'); await click('.payment-modal-close');
  console.log(`PASS ${width}x${height}: full-width payment history, billing tabs, pending queue, type/search filters, details, confirmation and settings`);
  return checks;
}
module.exports = { response, run };

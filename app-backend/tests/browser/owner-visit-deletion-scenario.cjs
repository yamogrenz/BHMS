const assert = require('node:assert/strict');
let rows = [], writes = [];
function response(endpoint, request) {
  if (endpoint === '/api/notifications') return [{
    id: 904, message: 'Manager Sam Rivera declined a visit for Room 104 at Garden House.',
    tab: 'visits', read: false, target: { type: 'visit', recordId: 4 }, createdAt: '2026-12-15T15:01:00Z',
  }];
  if (endpoint === '/api/notifications/read') return { readIds: [904] };
  if (endpoint === '/api/visits' && request.method === 'GET') return rows;
  if (endpoint === '/api/visits/bulk' && request.method === 'DELETE') {
    const body = JSON.parse(request.postData);
    const deleted = rows.filter(row => body.ids.includes(row.id) && (['declined','cancelled'].includes(row.status) || row.status==='approved' && row.preferred_visit_date==='2020-01-01'));
    assert.equal(deleted.length, body.ids.length, 'The client must submit eligible records only');
    writes.push(body);
    rows = rows.filter(row => !body.ids.includes(row.id));
    return deleted.map(row => ({id:String(row.id)}));
  }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,visits}) {
  const photo=origin+'/tenant-preview.svg';
  rows=[['pending','2099-01-01'],['approved','2099-01-01'],['approved','2020-01-01'],['declined','2020-01-01'],['cancelled','2020-01-01'],['approved',null]].map(([status,date],i)=>({...visits[0],id:i+1,tenant_id:2,status,room_number:String(101+i),preferred_visit_date:date,preferred_visit_time:date?'14:30':null,tenant_name:'Maria Tenant',tenant_email:'maria.tenant@example.test',message:'Please share the viewing instructions. Thank you.',room_image_urls:[photo,photo+'#second']}));
  rows[3].manager_activity = [
    { id: 2, action: 'visit_declined', actor_name: 'Sam Rivera', created_at: '2026-12-15T15:01:00Z' },
    { id: 1, action: 'visit_time_proposed', actor_name: 'Alex Santos', created_at: '2026-12-15T01:15:00Z' },
  ];
  writes=[];setRole('owner','visits');
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Garden Owner',email:'owner@example.test'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab=visits'});
  const scope=width<=700?'.visit-mobile-card':'.visit-request-record';
  await ready(scope);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${scope}')].map(row=>!!row.querySelector('.visit-delete'))`),[false,false,true,true,true,false]);
  const deleteRow = await evaluate(`(()=>{const b=document.querySelector('${scope} .visit-delete'),row=b.parentElement,r=row.getBoundingClientRect(),s=getComputedStyle(row),button=b.getBoundingClientRect();return {available:r.width-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth),width:button.width,height:button.height};})()`);
  assert(Math.abs(deleteRow.available-deleteRow.width)<=2&&deleteRow.height>=(width<=700?44:0),'Delete must fill the vacant action row: '+JSON.stringify(deleteRow));
  await check(`owner visit deletion actions ${width}x${height}`);
  if(width===390)await screenshot('owner-visit-full-width-delete-'+width);
  async function checkConfirmation(count) {
    const summary=await evaluate(`(()=>{const d=document.querySelector('.delete-visit-confirmation'),r=d.getBoundingClientRect(),buttons=[...d.querySelectorAll('.modal-actions button')];return {title:d.querySelector('h2').textContent,description:d.querySelector('#delete-visit-description').textContent,paragraphs:d.querySelectorAll('p').length,role:d.getAttribute('role'),height:r.height,width:r.width,buttons:buttons.map(b=>({text:b.textContent.trim(),height:b.getBoundingClientRect().height,top:b.getBoundingClientRect().top})),cancelFocused:document.activeElement===buttons[0]};})()`);
    assert.equal(summary.title,count===1?'Delete visit request?':`Delete ${count} visit requests?`);
    assert.equal(summary.description,'This can’t be undone.');
    assert(summary.paragraphs===1&&summary.role==='alertdialog'&&summary.width<=380&&summary.height<=260&&summary.buttons.every(b=>b.height>=44)&&Math.abs(summary.buttons[0].top-summary.buttons[1].top)<=1&&summary.cancelFocused,JSON.stringify(summary));
    assert.deepEqual(summary.buttons.map(b=>b.text),['Cancel','Delete']);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.visit-delete-confirm')).backgroundColor`),'rgb(181, 53, 67)');
  }
  await evaluate(`document.querySelector('[aria-label^="Open notifications"]').click()`);
  await ready('.toolbar-alert-record');
  assert.match(await evaluate(`document.querySelector('.toolbar-alert-record').textContent`), /Sam Rivera declined a visit/);
  await evaluate(`document.querySelector('.toolbar-alert-record').click()`);
  await ready('.owner-visit-details app-manager-activity .entry');
  assert.match(await evaluate(`document.querySelector('.owner-visit-details app-manager-activity .entry').textContent`), /Sam Rivera.*Manager.*Declined the visit.*11:01 PM PHT/);
  await evaluate(`document.querySelector('app-manager-activity summary').click()`);
  assert.match(await evaluate(`document.querySelector('app-manager-activity details').innerText`), /Alex Santos/);
  await evaluate(`document.querySelector('app-manager-activity summary').click()`);
  const layout=await evaluate(`(()=>{const d=document.querySelector('.owner-visit-details'),body=d.querySelector('.visit-detail-body'),footer=d.querySelector('.visit-detail-footer'),facts=d.querySelector('.booking-detail-grid'),gallery=d.querySelector('.owner-visit-photos');return {width:d.clientWidth,height:d.clientHeight,scroll:d.scrollHeight,bodyHeight:body.clientHeight,first:body.firstElementChild===facts,duplicates:!!d.querySelector('.visit-detail-tenant,.visit-detail-email,.visit-detail-status'),factsTop:facts.getBoundingClientRect().top,galleryTop:gallery.getBoundingClientRect().top,footerBottom:footer.getBoundingClientRect().bottom,bottom:d.getBoundingClientRect().bottom,buttons:[...footer.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height)};})()`);
  assert(layout.width<=600&&layout.height<=660&&layout.scroll<=layout.height+1&&layout.bodyHeight>0&&layout.first&&!layout.duplicates&&layout.factsTop<layout.galleryTop&&layout.footerBottom<=layout.bottom+1&&layout.buttons.every(h=>h>=(width<=850?44:36)),JSON.stringify(layout));
  await check(`compact owner visit details ${width}x${height}`);
  if([1920,390,320].includes(width))await screenshot('owner-visit-compact-'+width);
  await evaluate(`document.querySelector('.owner-visit-details .owner-visit-photos>summary').click()`);
  assert(await evaluate(`document.querySelector('.owner-visit-photos').open`),'Room photos must expand without leaving the visit');
  await evaluate(`document.querySelector('.owner-visit-details .photo-open').click()`);await ready('.room-photo-viewer[open]');
  assert(await evaluate(`(()=>{const d=document.querySelector('.room-photo-viewer'),r=d.getBoundingClientRect();return d.matches(':modal')&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1;})()`));
  await evaluate(`document.querySelector('.photo-viewer-close').click()`);
  await evaluate(`document.querySelector('.owner-visit-details .visit-delete-action').click()`);await ready('.delete-visit-confirmation');
  await checkConfirmation(1);
  assert.equal(writes.length,0);
  assert(await evaluate(`document.querySelector('.visit-details-overlay').inert`));
  await check(`owner visit delete confirmation ${width}x${height}`);
  if([1920,390,320].includes(width))await screenshot('owner-visit-delete-confirmation-'+width);
  await evaluate(`document.querySelector('.visit-delete-keep').click()`);await ready('.owner-visit-details');
  assert.equal(writes.length,0);
  await evaluate(`document.querySelector('.owner-visit-details .visit-delete-action').click()`);await ready('.delete-visit-confirmation');
  await evaluate(`document.querySelector('.visit-delete-confirm').click()`);
  await ready(`${scope}:nth-child(5)`);
  assert.deepEqual(writes,[{ids:[4]}]);
  assert(await evaluate(`!document.querySelector('.owner-visit-details,.delete-visit-confirmation')`));
  await evaluate(`[...document.querySelectorAll('.owner-visits-card input[aria-label="Select all visible visit requests"]')].find(el=>el.getClientRects().length).click()`);await ready('.visit-bulk-delete');
  const toolbar=await evaluate(`(()=>{const h=document.querySelector('.owner-visits-card .visit-record-heading'),t=h.querySelector('h3').getBoundingClientRect(),buttons=[...h.querySelectorAll('.visit-bulk-actions button')].map(b=>b.getBoundingClientRect());return {title:t.toJSON(),buttons:buttons.map(r=>r.toJSON()),viewport:innerWidth};})()`);
  assert(toolbar.buttons.every(r=>r.left>=toolbar.title.right-1&&r.right<=toolbar.viewport&&r.height>=36),'Owner visit bulk controls must fit beside the title: '+JSON.stringify(toolbar));
  if([1920,390,320,844].includes(width))await screenshot('owner-visit-selected-refresh-'+width);
  assert(await evaluate(`document.querySelector('.visit-bulk-delete').textContent.includes('(2)')&&document.querySelector('.visit-bulk-approve').textContent.includes('(1)')`));
  await evaluate(`document.querySelector('.visit-bulk-delete').click()`);await ready('.delete-visit-confirmation');
  await checkConfirmation(2);
  assert.equal(writes.length,1);
  await evaluate(`document.querySelector('.visit-delete-confirm').click()`);
  await ready('.owner-visits-card:not([inert])');
  // Wait for both the write and its refresh to settle before checking remaining actions.
  await ready('.owner-visits-card .visit-approve');
  assert.deepEqual(writes,[{ids:[4]},{ids:[3,5]}]);
  assert.equal(rows.length,3);
  await evaluate(`document.querySelectorAll('${scope}')[1].click()`);await ready('.owner-visit-details');
  assert(await evaluate(`!document.querySelector('.owner-visit-details .visit-delete-action')&&!!document.querySelector('.owner-visit-details .visit-detail-hint')`));
  await check(`protected approved visit ${width}x${height}`);
  console.log(`PASS owner visit deletion and compact details ${width}x${height}`);
  return 5;
}
module.exports={response,run};

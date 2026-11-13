const assert=require('node:assert/strict');
let rows={},writes=[];
function response(endpoint,request){
 if(request.method==='GET'&&rows[endpoint])return rows[endpoint];
 if(request.method==='PATCH'&&endpoint==='/api/visits/status'){
  const body=JSON.parse(request.postData);writes.push(body);
  rows['/api/visits']=rows['/api/visits'].map(row=>body.ids.includes(Number(row.id))?{...row,status:body.status}:row);
  return rows['/api/visits'].filter(row=>body.ids.includes(Number(row.id)));
 }
 if(request.method==='PUT'&&/^\/api\/bookings\/\d+$/.test(endpoint)){
  const body=JSON.parse(request.postData),id=Number(endpoint.split('/').at(-1));writes.push(body);
  rows['/api/bookings']=rows['/api/bookings'].map(row=>row.id===id?{...row,status:body.status}:row);
  return {...rows['/api/bookings'][0],autoDeclinedIds:[]};
 }
 if(request.method==='POST'&&endpoint==='/api/bookings/owner-reviews'){
  const body=JSON.parse(request.postData);writes.push(body);
  rows['/api/bookings']=rows['/api/bookings'].map(row=>body.bookings.some(b=>b.id===row.id)?{...row,status:body.status}:row);
  return {bookings:rows['/api/bookings'].map(row=>({id:row.id,status:row.status}))};
 }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,bookings,visits,setRole}){
 let checks=0;
 const modal='.action-confirmation[open]';
 async function open(tab){
  rows={'/api/bookings':[{...bookings[0],status:'pending'}],'/api/visits':[{...visits[0],status:'pending',tenant_id:'2'}]};writes=[];
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Garden Owner',email:'owner@example.test'}))});`);
  setRole('owner',tab);await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});
  await ready(tab==='visits'?'.visit-request-record,.visit-mobile-card':'.booking-record,.booking-mobile-card');
 }
 async function assertDialog(label){
  await ready(modal);
  assert(await evaluate(`(()=>{const d=document.querySelector('${modal}'),r=d.getBoundingClientRect();return d.matches(':modal')&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1&&d.querySelector('.action-cancel')===document.activeElement;})()`),'Confirmation must be on top, fit screen and start with Cancel focused');
  assert(await evaluate(`(()=>{const d=document.querySelector('${modal}');return d.classList.contains('confirmation-card')&&d.clientWidth<=380&&!d.querySelector('.editor-decision-eyebrow')&&[...d.querySelectorAll('footer button')].every(b=>b.getBoundingClientRect().height>=44)&&d.querySelector('#action-confirm-description').textContent.length<=110;})()`),'All request decisions use the compact shared confirmation design');
  await check(label+' '+width+'x'+height);checks++;
 }
 for(const status of ['approved','declined']){
  await open('visits');
  await evaluate(`(()=>{const b=[...document.querySelectorAll('.visit-${status==='approved'?'approve':'decline'}')].find(b=>b.getClientRects().length);b.focus();b.click();})()`);
  await assertDialog('owner visit '+status);assert.equal(writes.length,0);
  await evaluate(`document.querySelector('${modal} .action-cancel').click()`);await ready('.visit-request-record,.visit-mobile-card');assert.equal(writes.length,0);
  await evaluate(`(()=>{const b=[...document.querySelectorAll('.visit-${status==='approved'?'approve':'decline'}')].find(b=>b.getClientRects().length);b.click();})()`);await ready(modal);
  await evaluate(`document.querySelector('${modal} .action-confirm').click()`);
  await ready(`.owner-visits-card .badge[data-status="${status}"]`);assert.equal(writes.length,1);assert.equal(writes[0].status,status);
 }
 await open('bookings');
 await evaluate(`(()=>{const r=[...document.querySelectorAll('.booking-record,.booking-mobile-card')].find(r=>r.getClientRects().length);r.click();})()`);
 await ready('.owner-booking-details');
 await evaluate(`(()=>{const b=[...document.querySelectorAll('.owner-booking-details button')].find(b=>b.textContent.trim()==='Confirm booking');b.focus();b.click();})()`);
 await assertDialog('owner booking details approval');assert.equal(writes.length,0);
 if([1920,390].includes(width))await screenshot('request-confirmation-'+width);
 await evaluate(`document.querySelector('${modal} .editor-decision-close').click()`);assert.equal(writes.length,0);
 assert(await evaluate(`!!document.querySelector('.owner-booking-details')`),'Cancelling must keep the booking open');
 await evaluate(`(()=>{const b=[...document.querySelectorAll('.owner-booking-details button')].find(b=>b.textContent.trim()==='Confirm booking');b.click();})()`);await ready(modal);
  await evaluate(`document.querySelector('${modal} .action-confirm').click()`);await ready('.owner-booking-details .owner-booking-status[data-status=confirmed]');
 assert.equal(writes.length,1);assert.equal(writes[0].status,'confirmed');
 await open('bookings');
 await evaluate(`(()=>{const r=[...document.querySelectorAll('.booking-record,.booking-mobile-card')].find(r=>r.getClientRects().length);r.querySelector('input[type=checkbox]').click();})()`);await ready('.booking-bulk-toolbar');
 await evaluate(`document.querySelector('.booking-bulk-toolbar .danger').click()`);
 await assertDialog('bulk booking decline');assert.equal(writes.length,0);
 await evaluate(`document.querySelector('${modal} .action-confirm').click()`);await ready('.badge[data-status=rejected]');
 assert.equal(writes.length,1);assert.equal(writes[0].status,'rejected');assert.equal(writes[0].bookings.length,1);
 // Admin approvals use the same confirmation, with only the requested record listed.
 for(const tab of ['properties','users']){
  rows={'/api/boarding-houses/manage':[{id:41,name:'Garden House',status:'pending',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',owner_name:'Garden Owner',owner_email:'owner@example.test',room_count:0,available_room_count:0,pending_booking_count:0}],'/api/users':[{id:42,role:'owner',full_name:'Garden Owner',email:'owner@example.test',is_active:true,owner_verification_status:'pending'}]};writes=[];
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'admin',full_name:'System Administrator',email:'admin@example.test'}))});`);
  setRole('admin',tab);await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});
  const selector=tab==='users'?'.users-reject':'.admin-property-reject';await ready(selector);
  await evaluate(`(()=>{const b=[...document.querySelectorAll('${selector}')].find(b=>b.getClientRects().length);b.focus();b.click();})()`);
  await assertDialog('admin '+tab+' rejection');assert.equal(writes.length,0);
  assert(await evaluate(`document.querySelector('${modal}').textContent.includes('Garden')`));
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await evaluate(`new Promise(resolve=>setTimeout(resolve,100))`);
  assert(await evaluate(`!document.querySelector('${modal}')`));
 }
 console.log('PASS request confirmation flow '+width+'x'+height);return checks;
}
module.exports={response,run};


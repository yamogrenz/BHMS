const assert=require('node:assert/strict');
let fixtures={},writes=[];
function response(endpoint,request){
 if(request.method==='GET'){
  if(endpoint==='/api/bookings')return [{...fixtures.booking,owner_id:1,status:'confirmed'}];
  if(endpoint==='/api/leases')return [{...fixtures.lease,owner_id:1}];
  if(endpoint==='/api/visits')return [{...fixtures.visit,owner_id:1,status:'approved'}];
  if(endpoint==='/api/payments/reminders')return [];
  if(endpoint==='/api/messages/contacts/1')return {id:1,full_name:'Garden Owner',role:'owner'};
 }
 if(endpoint==='/api/messages/conversations'&&request.method==='POST'){writes.push(JSON.parse(request.postData));return {id:27};}
 if(endpoint==='/api/messages/conversations/27/messages'&&request.method==='POST'){const body=JSON.parse(request.postData);writes.push(body);return {id:98,sender_id:2,body:body.body,created_at:new Date().toISOString(),client_message_id:body.clientMessageId};}
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,bookings,leases,visits}){
 fixtures={booking:bookings[0],lease:leases[0],visit:visits[0]};writes=[];
 setRole('tenant','overview');
 await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:2,role:'tenant',full_name:'Maria Tenant',email:'tenant@example.test'}))});`);
 for(const tab of ['bookings','leases','visits','overview']){
  await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:2,role:'tenant',full_name:'Maria Tenant',email:'tenant@example.test'}))});`);
  setRole('tenant',tab);await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});
  const row={bookings:'.tenant-room-link',leases:'.tenant-lease-row',visits:'.visit-tenant-link',overview:'.tenant-overview-actions'}[tab];await ready(row);
  if(tab!=='overview')await evaluate(`document.querySelector(${JSON.stringify(row)}).click()`);
  const details={bookings:'.tenant-booking-dialog',leases:'.tenant-lease-dialog',visits:'.visit-details-modal',overview:'.tenant-overview-actions'}[tab];await ready(details);
  await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(details+' button')})].find(b=>b.textContent.trim().startsWith('Message owner'));if(!b)throw Error('Missing Message owner on ${tab}');b.focus();b.click();})()`);await ready('.browse-message[open] .recipient strong');
  const before=writes.length;
  assert(await evaluate(`new URLSearchParams(location.search).get('tab')===${JSON.stringify(tab)}&&!!document.querySelector(${JSON.stringify(details)})`),'Keep original record and tab');
  assert(await evaluate(`(()=>{const d=document.querySelector('.browse-message'),r=d.getBoundingClientRect();return d.matches(':modal')&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&d.scrollWidth<=d.clientWidth+1&&document.querySelector('.app-shell').inert;})()`),'Composer fits above underlying dashboard');
  await check(`dashboard ${tab} message owner ${width}x${height}`);
  if(tab==='leases'&&[390,1920].includes(width))await screenshot('dashboard-message-owner-'+width);
  await evaluate(`(()=>{const t=document.querySelector('#browse-message-body');t.value='Can we discuss this room?';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await evaluate(`document.querySelector('.browse-message [type=submit]').click()`);await ready('.browse-message .sent-state');
  assert.equal(writes.length,before+2);assert(writes.at(-1).body.includes('Room 101'));
  if(tab!=='overview'){
   await evaluate(`document.querySelector('.browse-message .secondary').click()`);
   await ready(details);assert(await evaluate(`!document.querySelector('app-message-owner')&&!!document.querySelector(${JSON.stringify(details)})`),'Closing message keeps record details');
  }else{
   await evaluate(`document.querySelector('.browse-message .primary').click()`);await ready('app-messages');
   assert(await evaluate(`!document.querySelector('app-message-owner')&&new URLSearchParams(location.search).get('tab')==='messages'&&new URLSearchParams(location.search).get('conversation')==='27'`),'Explicit chat navigation closes popup on same dashboard');
  }
 }
 console.log(`PASS dashboard Message owner on bookings, leases, visits and overview ${width}x${height}`);return 4;
}
module.exports={response,run};

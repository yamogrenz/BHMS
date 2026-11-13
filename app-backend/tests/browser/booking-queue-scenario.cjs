const assert = require('node:assert/strict');
let records = [], writes = [];
function response(endpoint, request) {
  if (endpoint === '/api/bookings' && request.method === 'GET') return records;
  const single = /^\/api\/bookings\/(\d+)$/.exec(endpoint);
  if (single && request.method === 'PUT') {
    const {status}=JSON.parse(request.postData),id=Number(single[1]),selected=records.find(row=>row.id===id);
    assert.equal(selected.status,'pending');
    if(status==='confirmed')assert(selected.available_slots>=selected.number_of_occupants);
    records=records.map(row=>({...row,...(row.id===id?{status}:{}),...(status==='confirmed'&&row.room_id===selected.room_id?{available_slots:row.available_slots-selected.number_of_occupants}:{})}));
    writes.push({id,status});return {...records.find(row=>row.id===id),autoDeclinedIds:[]};
  }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,bookings}){
  setRole('owner');writes=[];let checks=0;
  records=bookings.slice(0,4).map((row,index)=>({...row,id:index+1,room_id:index<2?7:8,status:'pending',room_status:'available',capacity:index<2?5:1,available_slots:index<2?5:1,number_of_occupants:1}));
  await evaluate(`localStorage.setItem('bhms_token','booking-queue-layout');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Alex Owner',email:'owner@example.test'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});
  const row=width>850?'.booking-record':'.booking-mobile-card';await ready(row);
  for(let index=0;index<2;index++)await evaluate(`document.querySelectorAll('${row}')[${index}].querySelector('input[type="checkbox"]').click()`);
  await ready('.booking-bulk-toolbar');assert(await evaluate(`!document.querySelector('.booking-bulk-toolbar button').disabled`),'Multiple applicants for the same room can be selected when they fit');
  assert(await evaluate(`!document.querySelector('.booking-selection-hint')`));
  await check(`same-room booking selection ${width}x${height}`);checks++;
  for(let index=0;index<2;index++)await evaluate(`document.querySelectorAll('${row}')[${index}].querySelector('input[type="checkbox"]').click()`);
  const open=async id=>{
    const ref=records.find(record=>record.id===id).booking_reference;
    await evaluate(`[...document.querySelectorAll('${row}')].find(el=>(el.getAttribute('aria-label')||el.textContent).includes(${JSON.stringify(ref)})).click()`);await ready('.owner-booking-details');
  };
  const close=async()=>{await evaluate(`document.querySelector('.owner-booking-close').click()`);await ready('body:not(:has(.owner-booking-details))');};
  const approve=async()=>{
    await evaluate(`document.querySelector('.owner-booking-approve').click()`);await ready('.action-confirmation[open]');
    assert(await evaluate(`document.querySelector('.action-confirmation').textContent.includes('Other requests stay pending')`));
    await evaluate(`document.querySelector('.action-confirmation .action-confirm').click()`);await ready('.owner-booking-status[data-status="confirmed"]');
  };
  await open(1);assert(await evaluate(`document.querySelector('.booking-approval-notice').textContent.includes('Other requests stay pending')`));
  await check(`pending-preserving booking confirmation ${width}x${height}`);checks++;
  assert.equal(writes.length,0);await approve();assert.deepEqual(writes,[{id:1,status:'confirmed'}]);
  assert.deepEqual(records.map(record=>record.status),['confirmed','pending','pending','pending']);assert.equal(records[1].available_slots,4);await close();
  await open(2);assert(await evaluate(`!document.querySelector('.owner-booking-approve').disabled`));await close();
  await open(3);await approve();await close();assert.equal(records[3].status,'pending');assert.equal(records[3].available_slots,0);
  await open(4);assert(await evaluate(`document.querySelector('.owner-booking-approve').disabled&&!document.querySelector('.owner-booking-reject').disabled`));
  assert(await evaluate(`getComputedStyle(document.querySelector('.owner-booking-approve')).backgroundColor==='rgb(232, 236, 233)'`),'Blocked acceptance looks inactive');
  assert(await evaluate(`document.querySelector('.booking-approval-notice').textContent.includes('No spots available')`));
  await check(`full room keeps pending booking ${width}x${height}`);checks++;
  if([1440,390,320].includes(width))await screenshot(`pending-booking-full-room-${width}`);
  assert.equal(writes.length,2);await close();
  console.log(`PASS ${width}x${height}: same-room selections, preserved pending requests and full-room guards`);return checks;
}
module.exports={response,run};

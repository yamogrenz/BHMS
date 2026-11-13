const assert=require('node:assert/strict');
let deleted=false,writes=[];
const counts=(blocked=false)=>({'bookings':blocked?3:0,'leases':blocked?1:0,'visit requests':blocked?2:0,'payments':blocked?2:0,'payment attempts':blocked?1:0,'maintenance requests':blocked?1:0,'waitlist entries':blocked?2:0});
function response(endpoint,request){
  if(endpoint==='/api/boarding-houses/mine')return [{id:1,name:'Garden House',status:'approved'}];
  if(endpoint==='/api/rooms/mine')return [10,20,30,40].filter(id=>!(deleted&&id===10)).map(id=>({id,boarding_house_id:1,boarding_house_name:'Garden House',room_number:String(id),room_type:'bedspace',monthly_rate:1500,capacity:2,available_slots:id===30?0:2,leased_occupants:id===30?2:0,status:'available',image_urls:[]}));
  const match=endpoint.match(/^\/api\/rooms\/(\d+)(\/deletion-check)?$/);
  if(match){
    const id=Number(match[1]);
    if(match[2])return {canDelete:id===10||id===40,occupants:id===30?2:0,linkedRecordCounts:counts(id===20||id===30)};
    if(request.method==='DELETE'){writes.push(id);if(id===10)deleted=true;return id===40 ? {code:'ROOM_HAS_LINKED_RECORDS',occupants:0,linkedRecordCounts:{'visit requests':1}} : {};}
  }
  return [];
}
const conflict=request=>request.method==='DELETE'&&new URL(request.url).pathname==='/api/rooms/40';
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  let checks=0;deleted=false;writes=[];setRole('owner');
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Owner',email:'owner@example.test'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.owner-room-card');
  async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function open(id){await click('.owner-room-card[aria-label="View details for room '+id+'"] .room-card-actions .reject');await ready('.delete-room-confirmation:not([aria-busy="true"])');}
  async function layout(label){await check(`room deletion ${label} ${width}x${height}`);checks++;const box=await evaluate(`(()=>{const d=document.querySelector('.delete-room-confirmation'),r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:d.scrollWidth,width:d.clientWidth};})()`);assert(box.left>=0&&box.right<=width&&box.top>=0&&box.bottom<=height&&box.scroll<=box.width+1,'Deletion message must fit the viewport');}
  await open(20);await layout('linked history');
  assert(await evaluate(`document.querySelector('#delete-room-title').textContent.includes('cannot be deleted') && document.querySelector('.room-delete-blocked').textContent.includes('vacant') && document.querySelectorAll('.room-delete-links li').length===7 && !document.querySelector('.room-delete-confirm') && document.querySelector('.app-shell').inert`));
  if([1920,390,320].includes(width))await screenshot(`room-delete-blocked-${width}`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});await ready('.owner-room-card');assert(await evaluate(`!document.querySelector('.delete-room-confirmation')`));assert.equal(writes.length,0);
  await open(30);assert(await evaluate(`document.querySelector('.room-delete-blocked').textContent.includes('still has occupants') && document.querySelector('.room-delete-links').textContent.includes('Current occupants') && !document.querySelector('.room-delete-confirm')`));await click('.room-delete-header .modal-close');
  await open(40);await click('.room-delete-confirm');await ready('.room-delete-blocked');await layout('newly linked history');assert(await evaluate(`document.querySelector('.room-delete-links').textContent.includes('Visit Requests') && !document.querySelector('.room-delete-confirm')`));await click('.room-delete-header .modal-close');
  await open(10);await layout('vacant confirmation');assert(await evaluate(`!document.querySelector('.room-delete-confirm').disabled && document.querySelector('.room-delete-clear').textContent.includes('Ready to delete')`));await click('.room-delete-header .modal-close');assert.deepEqual(writes,[40]);
  await open(10);await click('.room-delete-confirm');await ready('.property-success-toast');assert.deepEqual(writes,[40,10]);assert(await evaluate(`!document.querySelector('.owner-room-card[aria-label="View details for room 10"]') && document.querySelectorAll('.owner-room-card').length===3 && !document.querySelector('.delete-room-confirmation')`));
  console.log(`PASS ${width}x${height}: protected room deletion, linked counts, occupancy, cancel and success`);return checks;
}
module.exports={response,conflict,run};

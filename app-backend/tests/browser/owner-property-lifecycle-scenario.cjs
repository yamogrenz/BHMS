const assert=require('node:assert/strict');
let paused=false,emptyDeleted=false,writes=[];
const house=()=>({id:1,name:'Garden House',address_line:'Main Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',owner_deactivated:paused,permit_workflow_enabled:true,permit_status:'valid',permit_can_accept_new_requests:!paused,property_images:[]});
const empty=()=>({...house(),id:2,name:'Empty property',status:'pending',owner_deactivated:false,permit_workflow_enabled:false});
function response(endpoint,request){
 if(endpoint==='/api/boarding-houses/mine')return [house(),...(!emptyDeleted?[empty()]:[])];
 if(endpoint==='/api/rooms/mine')return [10,11].map(id=>({id,boarding_house_id:1,boarding_house_name:'Garden House',room_number:String(id),room_type:'bedspace',status:'available',capacity:2,monthly_rate:1500,available_slots:1,leased_occupants:1}));
 const check=endpoint.match(/^\/api\/boarding-houses\/owner\/(1|2)\/deletion-check$/);
 if(check)return {property:check[1]==='1'?house():empty(),canDelete:check[1]==='2',linkedRecordCounts:check[1]==='1'?{rooms:2,bookings:2,leases:1,payments:3,'permit review history':2}:{rooms:0}};
 if(endpoint==='/api/boarding-houses/owner/1/availability'&&request.method==='POST'){
  const body=JSON.parse(request.postData);assert.equal(body.confirmChange,true);assert.equal(body.expectedStatus,'approved');assert.equal(body.expectedOwnerDeactivated,paused);writes.push({kind:'availability',active:body.active});paused=!body.active;return house();
 }
 if(endpoint==='/api/boarding-houses/2'&&request.method==='DELETE'){
  const body=JSON.parse(request.postData);assert.deepEqual(body,{confirmDeletion:true,expectedStatus:'pending',expectedOwnerDeactivated:false});writes.push({kind:'delete',id:2});emptyDeleted=true;return {};
 }
 return undefined;
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
 paused=false;emptyDeleted=false;writes=[];setRole('owner');let checks=0;
 await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:7,role:'owner',full_name:'Owner',email:'owner@example.test'}))});localStorage.setItem('bhms:owner:7:properties:view','list');`);
 await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.owner-property-card');
 const click=async selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const menu=async(emptyProperty=false)=>{const selector=`${emptyProperty?'[aria-label="View property Empty property"]':'.owner-property-card'} .owner-property-more`;await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);await new Promise(resolve=>setTimeout(resolve,100));await click(selector);await ready('.owner-property-action-menu[open]');};
 const choose=async action=>{await click('.owner-property-action-menu[open] '+action);};
 const confirmation=async()=>ready('app-action-confirmation dialog[open]');
 const layout=async(label,selector)=>{await check(`owner property ${label} ${width}x${height}`);checks++;assert(await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;})()`),'Property action card must stay inside the viewport');};
 await menu();await choose('.owner-property-availability');await confirmation();await layout('deactivation confirmation','app-action-confirmation dialog');assert.equal(writes.length,0);await click('app-action-confirmation .action-cancel');assert.equal(writes.length,0);
 await menu();await choose('.owner-property-availability');await confirmation();await click('app-action-confirmation .action-confirm');await ready('.owner-property-paused');
 assert.deepEqual(writes,[{kind:'availability',active:false}]);assert(await evaluate(`document.querySelectorAll('.owner-property-card').length===2&&document.querySelector('.owner-property-primary').textContent.includes('Reactivate')`),'Deactivation must retain records and offer reactivation');await layout('deactivated list','.owner-inventory-card');
 await click('.owner-property-primary');await confirmation();await click('app-action-confirmation .action-confirm');await ready('.owner-property-card .manage-rooms-button');assert.equal(paused,false);assert.deepEqual(writes.map(w=>w.kind),['availability','availability']);
 await menu();await choose('.owner-property-delete');await ready('.delete-property-confirmation[aria-busy="false"]');
 assert(await evaluate(`document.querySelector('#delete-property-title').textContent.includes('cannot be deleted')&&!document.querySelector('.delete-property-confirm')&&document.querySelector('.owner-property-delete-links').textContent.includes('Rooms')&&document.querySelector('.owner-property-deactivate-instead')`),'Linked properties must never offer a Delete confirmation');await layout('blocked deletion','.delete-property-confirmation');
 if([1440,390,320].includes(width))await screenshot(`owner-property-blocked-${width}`);
 await click('.owner-property-deactivate-instead');await confirmation();await click('app-action-confirmation .action-cancel');assert.equal(writes.length,2);
 await menu(true);await choose('.owner-property-delete');await ready('.delete-property-confirm');await layout('empty property deletion','.delete-property-confirmation');await click('.delete-property-cancel');assert.equal(writes.length,2);
 await menu(true);await choose('.owner-property-delete');await ready('.delete-property-confirm');await click('.delete-property-confirm');await ready('.owner-property-card');
 assert.deepEqual(writes,[{kind:'availability',active:false},{kind:'availability',active:true},{kind:'delete',id:2}]);assert(await evaluate(`document.querySelectorAll('.owner-property-card').length===1&&document.querySelector('.owner-property-card h4').textContent==='Garden House'`));
 console.log(`PASS ${width}x${height}: protected owner property deletion and confirmed deactivation/reactivation`);return checks;
}
module.exports={response,run};

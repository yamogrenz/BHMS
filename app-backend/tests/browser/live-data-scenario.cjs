const assert=require('node:assert/strict');
let phase=0;
const property=()=>({id:1,name:'Live Property',status:'approved',owner_id:1,owner_name:'Alex Owner',owner_email:'owner@example.test',address_line:'Main Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',room_count:phase?2:1,available_room_count:phase?2:1,pending_booking_count:0});
const rooms=()=>[{id:1,owner_id:1,boarding_house_id:1,boarding_house_name:'Live Property',room_number:phase?'AUTOMATIC-'+phase:'101',room_type:'bedspace',monthly_rate:phase?2100:1500,capacity:2,available_slots:1,status:'available',description:'A room for automatic update checks.',image_urls:[],barangay:'Estancia',municipality:'Kalibo',province:'Aklan'},...(phase?[{id:2,owner_id:1,boarding_house_id:1,boarding_house_name:'Live Property',room_number:'102',room_type:'single',monthly_rate:1800,capacity:1,available_slots:1,status:'available',image_urls:[]}]:[])];
function response(endpoint){
  if(['/api/rooms','/api/rooms/mine'].includes(endpoint))return rooms();
  if(['/api/boarding-houses','/api/boarding-houses/mine','/api/boarding-houses/manage'].includes(endpoint))return [property()];
  if(endpoint==='/api/users')return [{id:3,full_name:'Existing user',email:'existing@example.test',role:'tenant',is_active:true,created_at:'2026-10-01T08:00:00Z'},...Array.from({length:phase},(_,index)=>({id:index+4,full_name:'AUTOMATIC-'+(index+1),email:'new'+index+'@example.test',role:'tenant',is_active:true,created_at:new Date().toISOString()}))];
  if(endpoint==='/api/bookings')return [{...rooms()[0],id:1,room_id:1,tenant_id:2,tenant_name:'Jamie Tenant',booking_reference:'BK-LIVE-101',move_in_date:'2026-12-01',status:phase?'confirmed':'pending',created_at:'2026-10-01T08:00:00Z',number_of_occupants:1,lease_duration_type:'open_ended'}];
  return [];
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  let checks=0;
  const cases=width>700?[
    ['guest','/','.home-room-card','home'],['owner','/dashboard?tab=rooms','.owner-room-card','owner'],['tenant','/dashboard?tab=bookings','.tenant-booking-row','tenant'],['admin','/dashboard?tab=users','.users-records','admin'],['tenant','/browse','.tenant-browse .room-card','browse'],
  ]:[['guest','/','.home-room-card','home'],['owner','/dashboard?tab=rooms','.owner-room-card','owner'],['tenant','/browse','.tenant-browse .room-card','browse']];
  async function changed(label,max=8500){const end=Date.now()+max;while(Date.now()<end){if(await evaluate(`document.body.textContent.includes(${JSON.stringify('AUTOMATIC-'+phase)})`))return;await evaluate(`new Promise(resolve=>setTimeout(resolve,100))`);}throw Error(label+' did not update automatically');}
  for(const[role,route,selector,label]of cases){
    phase=0;setRole(role,route.includes('tab=')?route.split('tab=')[1]:'overview');
    await evaluate(`for(const account of ['owner:1','tenant:2','admin:1']){localStorage.removeItem('bhms:'+account+':activity-v1');}`);
    await evaluate(role==='guest'?`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear();localStorage.removeItem('bhms_rooms_cache');localStorage.removeItem('bhms_properties_cache');`:`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:role==='tenant'?2:1,role,full_name:'Example Account',email:'example@test.invalid'}))});`);
    await send('Page.navigate',{url:origin+route});await ready(selector);
    await evaluate(`window.__automaticRefreshPage='same-page';`);
    if(role==='owner'){
      await evaluate(`document.querySelector('.rooms-page .dashboard-add-button').click()`);await ready('.add-room-card');
      await evaluate(`(()=>{for(const[name,value]of Object.entries({roomNumber:'UNSAVED-DRAFT',rate:'1234'})){const field=document.querySelector('.add-room-card [name="'+name+'"]');field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
    }
    phase=1;await changed(label);
    assert(await evaluate(`window.__automaticRefreshPage==='same-page'`),'Fetching must not reload the document');
    if(role==='owner'){
      assert(await evaluate(`document.querySelector('.add-room-card [name="roomNumber"]').value==='UNSAVED-DRAFT'&&document.querySelector('.add-room-card [name="rate"]').value==='1234'`),'Background data must not overwrite a room draft');
      await evaluate(`document.querySelector('.add-room-card .modal-close').click()`);
    }
    await check(`automatic data ${label} ${width}x${height}`);checks++;
    await evaluate(`new Promise(resolve=>setTimeout(resolve,220))`);
    phase=2;await evaluate(`window.dispatchEvent(new Event('online'));`);await changed(label+' reconnect',2200);
    assert(await evaluate(`window.__automaticRefreshPage==='same-page'`));
    await check(`automatic reconnect ${label} ${width}x${height}`);checks++;
    if([1440,390].includes(width))await screenshot(`automatic-${label}-${width}`);
    console.log(`PASS ${label} ${width}x${height}: new data and reconnect without reloading`);
  }
  return checks;
}
module.exports={response,run};

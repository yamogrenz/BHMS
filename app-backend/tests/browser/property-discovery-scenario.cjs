const assert = require('node:assert/strict');
let saved = new Set();
function response(endpoint, request, photo) {
  if (endpoint === '/api/boarding-houses/discover') return [
    {id:'10',name:'Kalibo Garden Boarding House',address_line:'12 Mabini Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',description:'Bright rooms with shared facilities. A welcoming place to stay in Kalibo.',rules:'Quiet hours after 10 PM.\nRespect shared spaces.',amenities:['Free Wi-Fi','Shared kitchen'],property_images:[photo,photo+'?second']},
    {id:'20',name:'Kalibo Garden Boarding House',barangay:'Andagao',municipality:'Kalibo',province:'Aklan',property_images:[photo]},
    {id:'30',name:'Town House',barangay:'Poblacion',property_images:[]},
  ];
  if (endpoint === '/api/rooms') return [
    {id:'1',boarding_house_id:'10',owner_id:'1',boarding_house_name:'Kalibo Garden Boarding House',room_number:'101',room_type:'single',monthly_rate:2000,capacity:1,available_slots:1,status:'available',image_urls:[photo],barangay:'Estancia',municipality:'Kalibo',province:'Aklan',property_rules:'Quiet hours'},
    {id:'2',boarding_house_id:10,owner_id:1,boarding_house_name:'Kalibo Garden Boarding House',room_number:'102',room_type:'bedspace',monthly_rate:1500,capacity:5,available_slots:0,status:'occupied',image_urls:[photo],property_rules:'Quiet hours'},
    {id:'3',boarding_house_id:20,owner_id:2,boarding_house_name:'Kalibo Garden Boarding House',room_number:'201',room_type:'double',monthly_rate:3000,capacity:2,available_slots:2,status:'available',image_urls:[photo]},
  ];
  if (endpoint === '/api/rooms/saved') return {roomIds:[...saved]};
  const match=/^\/api\/rooms\/(\d+)\/saved$/.exec(endpoint);
  if (match) { const roomId=Number(match[1]),isSaved=request.method==='PUT';isSaved?saved.add(roomId):saved.delete(roomId);return {roomId,saved:isSaved}; }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole}) {
  saved.clear();setRole('tenant','');
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
  await send('Page.navigate',{url:origin+'/browse'});await ready('.browse-room-grid .room-card');
  async function checkViewSwitch(heading) {
    const rects=await evaluate(`(()=>{const heading=document.querySelector(${JSON.stringify(heading)});return {tabs:heading.querySelector(innerWidth<=700?'.browse-mobile-mode':'.browse-views').getBoundingClientRect().toJSON(),filter:heading.querySelector('.filter-summary').getBoundingClientRect().toJSON()};})()`);
    const {tabs,filter}=rects;
    const aligned=Math.abs((tabs.top+tabs.bottom-filter.top-filter.bottom)/2)<4&&filter.left>=tabs.right&&filter.left-tabs.right<25;
    if(!aligned)await screenshot('browse-switch-alignment-debug-'+width);
    assert(aligned,'The Rooms/Properties switch must sit next to the filter icon: '+JSON.stringify(rects));
  }
  await checkViewSwitch('.inventory-heading');
  const roomHeading=await evaluate(`(()=>{const heading=document.querySelector('.inventory-heading');return {height:heading.getBoundingClientRect().height,filter:heading.querySelector('.filter-summary').getBoundingClientRect().toJSON()};})()`);
  await check(`room browse toolbar ${width}x${height}`);
  if ([1920,390,320].includes(width)) await screenshot('browse-room-toolbar-'+width);
  await evaluate(`(()=>{if(innerWidth<=700){const select=document.querySelector('.browse-mode-selector select');select.value='properties';select.dispatchEvent(new Event('change',{bubbles:true}));}else document.querySelectorAll('.browse-views button')[1].click();})()`);await ready('.property-card');
  await checkViewSwitch('.property-list-heading');
  const propertyHeading=await evaluate(`(()=>{const heading=document.querySelector('.property-list-heading');return {height:heading.getBoundingClientRect().height,filter:heading.querySelector('.filter-summary').getBoundingClientRect().toJSON()};})()`);
  assert(propertyHeading.height<=roomHeading.height+2,'Properties should use no more heading space than Rooms: '+JSON.stringify({roomHeading,propertyHeading}));
  assert(Math.abs(roomHeading.filter.x-propertyHeading.filter.x)<=1&&propertyHeading.filter.y<=roomHeading.filter.y+2,'Property browse tools should align with the room controls without extra vertical space');
  assert.equal(await evaluate(`document.querySelectorAll('.property-card').length`),3);
  await check(`property discovery cards ${width}x${height}`);
  if ([1920,390].includes(width)) await screenshot('property-discovery-'+width);
  await evaluate(`document.querySelector('.property-list-heading .filter-search-button').click()`);
  await ready('.property-list-heading input[type="search"]');
  await evaluate(`(()=>{const input=document.querySelector('.property-list-heading input[type="search"]');input.value='Town';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await ready('.property-card:only-child');
  assert.equal(await evaluate(`document.querySelector('.property-card h3').textContent`),'Town House');
  await evaluate(`(()=>{const input=document.querySelector('.property-list-heading input[type="search"]');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await ready('.property-card:nth-child(3)');
  await evaluate(`document.querySelector('.property-card').click()`);
  await ready('.property-detail-heading');
  assert.equal(await evaluate(`document.querySelectorAll('.property-room').length`),2);
  await check(`property details ${width}x${height}`);
  if ([1920,390].includes(width)) await screenshot('property-discovery-details-'+width);
  await evaluate(`document.querySelector('.property-gallery .photo-open').click()`);await ready('.room-photo-viewer[open]');
  await check(`public property photo viewer ${width}x${height}`);
  await evaluate(`document.querySelector('.photo-viewer-close').click();document.querySelector('.property-room .save-room').click()`);
  await ready('.property-room .save-room[aria-pressed="true"]');
  assert.deepEqual([...saved],[1]);
  await evaluate(`document.querySelector('.property-room .room-open').click()`);await ready('.room-details-card');
  await check(`property room details ${width}x${height}`);
  await evaluate(`document.querySelector('.room-details-card .modal-close').click();document.querySelector('.full-room .room-open').click()`);await ready('.room-details-card');
  assert(await evaluate(`document.querySelector('.room-details-card').textContent.includes('Fully Booked')`),'Full room must remain nonbookable');
  await evaluate(`document.querySelector('.room-details-card .modal-close').click();document.querySelector('.property-detail-heading button').click()`);await ready('.property-card');
  await evaluate(`document.querySelector('.property-list-heading .filter-summary').click()`);await ready('.filter-panel[role="dialog"]');
  await check(`property filters ${width}x${height}`);
  await evaluate(`document.querySelector('.filter-panel select').value='Estancia';document.querySelector('.filter-panel select').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.filter-panel .filter-show-results').click()`);
  await ready('.property-card:only-child');
  assert.equal(await evaluate(`document.querySelector('.property-card h3').textContent`),'Kalibo Garden Boarding House');
  console.log(`PASS properties, search, details, photos, saved rooms and filters ${width}x${height}`);
  return 6;
}
module.exports={response,run};

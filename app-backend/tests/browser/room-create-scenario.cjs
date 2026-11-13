const assert=require('node:assert/strict');
let mode='single',created=[],uploads=0,writes=[];
const properties=()=>[{id:'1',name:'Garden House',status:'approved',barangay:'Estancia',municipality:'Kalibo',province:'Aklan'},...(mode==='multiple'?[{id:'2',name:'Second House',status:'approved',barangay:'Tigayon',municipality:'Kalibo',province:'Aklan'}]:[])];
function response(endpoint,request,photo) {
  if(endpoint==='/api/boarding-houses/mine')return properties();
  if(endpoint==='/api/rooms/mine')return [{id:10,boarding_house_id:1,boarding_house_name:'Garden House',room_number:'101',room_type:'single',capacity:1,available_slots:1,monthly_rate:1500,status:'available',image_urls:[]},...created];
  if(endpoint==='/api/rooms'&&request.method==='POST'){
    const body=JSON.parse(request.postData);writes.push(body);
    const row={id:90+created.length,boarding_house_id:body.boardingHouseId,boarding_house_name:'Garden House',room_number:body.roomNumber,room_type:body.roomType,monthly_rate:body.monthlyRate,capacity:body.capacity,available_slots:body.capacity,description:body.description,status:'available',image_urls:[]};created.push(row);return row;
  }
  if(endpoint==='/api/images'&&request.method==='POST'){uploads++;if(created.length)created.at(-1).image_urls.push(photo);return {id:500+uploads,file_url:photo};}
  return [];
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  let checks=0;mode='single';created=[];uploads=0;writes=[];setRole('owner');
  async function visit(){await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.rooms-page .dashboard-add-button');}
  async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function fill(name,value){await evaluate(`(()=>{const f=document.querySelector('.add-room-card [name="'+${JSON.stringify(name)}+'"]');f.value=${JSON.stringify(value)};f.dispatchEvent(new Event(f.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);}
  async function layout(label){await check(`owner create room ${label} ${width}x${height}`);checks++;}
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Alex Owner',email:'owner@example.test'}))});`);
  await visit();await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  const emptyDraft=async()=>assert(await evaluate(`(()=>{const form=document.querySelector('.add-room-card');return ['house','roomNumber','roomType','rate','capacity','roomDescription'].every(name=>form.querySelector('[name="'+name+'"]').value==='')&&!form.querySelector('.room-photo-previews')&&!form.querySelector('.room-create-alert')&&!form.querySelector('.room-photo-warning');})()`),'A fresh room draft must have empty fields, photos and validation state');
  await emptyDraft();
  assert(await evaluate(`!document.querySelector('.add-room-card [type="submit"]').disabled`),'Incomplete forms must explain validation when submitted');
  await click('.add-room-card [type="submit"]');await ready('.room-create-alert');
  assert.equal(writes.length,0);assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Select an approved property')`));
  await fill('house','1');await fill('roomNumber','108');await fill('roomType','bedspace');await fill('rate','1000');await fill('capacity','5');
  await evaluate(`(()=>{const data=new DataTransfer();for(let i=0;i<3;i++){const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const ctx=canvas.getContext('2d');ctx.fillStyle=['#b8d8ca','#ddc899','#b6ccdf'][i];ctx.fillRect(0,0,640,480);ctx.fillStyle='#173e39';ctx.font='40px sans-serif';ctx.fillText('Room photo '+(i+1),40,240);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));data.items.add(new File([bytes],'room-'+(i+1)+'.png',{type:'image/png'}));}const input=document.querySelector('.add-room-card [name="roomPhotos"]');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await ready('.add-room-card .room-photo-previews .editor-photo-open');await layout('photo controls');
  assert(await evaluate(`(()=>{return [...document.querySelectorAll('.add-room-card .room-photo-previews figure')].every(f=>{const button=f.querySelector('.remove-photo'),r=button.getBoundingClientRect(),frame=f.getBoundingClientRect();return button.textContent.trim()==='Remove'&&r.height>=36&&r.bottom<=frame.bottom+1;});})()`),'Remove controls must remain visible below each preview');
  await evaluate(`document.querySelectorAll('.add-room-card .editor-photo-open')[1].scrollIntoView({block:'center'});document.querySelectorAll('.add-room-card .editor-photo-open')[1].click()`);
  await ready('.room-photo-viewer[open]');await layout('larger photo');
  assert(await evaluate(`document.querySelector('.room-photo-viewer').matches(':modal')&&document.querySelector('.room-photo-viewer header span').textContent.includes('Photo 2 of 3')`));
  if([1920,390,320].includes(width))await screenshot(`add-room-photo-larger-${width}`);
  await click('.photo-viewer-close');await ready('.add-room-card');
  assert(await evaluate(`!document.querySelector('.room-photo-viewer[open]')&&document.activeElement.classList.contains('editor-photo-open')`));
  await click('.add-room-card .remove-photo');
  assert.equal(await evaluate(`document.querySelectorAll('.add-room-card .room-photo-previews figure').length`),2);
  await layout('remaining photos');
  if([1920,390,320].includes(width))await screenshot(`add-room-ready-${width}`);
  await click('.add-room-card [type="submit"]');await ready('.main-content .notice');
  assert.equal(writes.length,1);assert.equal(writes[0].boardingHouseId,1);assert.equal(writes[0].roomNumber,'108');assert.equal(writes[0].capacity,5);
  for(let index=0;index<40&&uploads!==2;index++)await evaluate(`new Promise(resolve=>setTimeout(resolve,30))`);
  assert.equal(uploads,2,'Only the remaining selected photos should upload');assert(await evaluate(`!document.querySelector('.add-room-card')`));
  for(const closeWay of ['x','cancel','backdrop','escape']){
    await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');await emptyDraft();
    await fill('house','1');await fill('roomNumber','draft-202');await fill('roomType','transient');await fill('rate','1800');await fill('capacity','4');await fill('roomDescription','Discard this draft');
    await evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));const data=new DataTransfer();data.items.add(new File([bytes],'draft.png',{type:'image/png'}));const input=document.querySelector('.add-room-card [name="roomPhotos"]');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await ready('.add-room-card .room-photo-previews img');
    if(closeWay==='escape')await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    else if(closeWay==='backdrop')await evaluate(`document.querySelector('.add-room-card').closest('.details-overlay').click()`);
    else await click(closeWay==='x'?'.add-room-card .modal-close':'.add-room-card .modal-actions .mini');
    await evaluate(`new Promise(resolve=>setTimeout(resolve,40))`);
    assert(await evaluate(`!document.querySelector('.add-room-card')`),'The '+closeWay+' action must dismiss the form');
    assert.equal(writes.length,1,'Closing a draft must never submit it');
  }
  mode='multiple';await visit();await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  assert.equal(await evaluate(`document.querySelector('.add-room-card [name="house"]').value`),'');
  await click('.add-room-card [type="submit"]');await ready('.room-create-alert');
  assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Select an approved property')&&document.activeElement.name==='house'`));
  assert.equal(writes.length,1,'A missing property must never create a room');await layout('property validation');
  await fill('house','2');await fill('roomNumber','201');await fill('roomType','single');await fill('rate','1800');
  await click('.add-room-card [type="submit"]');await ready('.main-content .notice');
  assert.equal(writes.length,2);assert.equal(writes[1].boardingHouseId,2);assert.equal(writes[1].capacity,1);
  assert(await evaluate(`!document.querySelector('.add-room-card')`),'Choosing the missing property must allow the owner to create the room');
  console.log(`PASS ${width}x${height}: owner creation, property validation, photo removal and larger viewing`);
  return checks;
}
module.exports={response,run};

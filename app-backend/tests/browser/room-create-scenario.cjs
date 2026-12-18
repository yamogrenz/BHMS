const assert=require('node:assert/strict');
let mode='single',created=[],uploads=0,writes=[];
const properties=()=>[{id:'1',name:'Garden House',status:'approved',barangay:'Estancia',municipality:'Kalibo',province:'Aklan'},...(mode==='multiple'?[{id:'2',name:'Second House',status:'approved',barangay:'Tigayon',municipality:'Kalibo',province:'Aklan'}]:[])];
function response(endpoint,request,photo) {
  if(endpoint==='/api/boarding-houses/mine')return properties();
  if(endpoint==='/api/rooms/mine')return [{id:10,boarding_house_id:1,boarding_house_name:'Garden House',room_number:'101',room_type:'single',capacity:1,available_slots:1,monthly_rate:1500,status:'available',image_urls:[]},...created];
  if(endpoint==='/api/rooms'&&request.method==='POST'){
    const body=JSON.parse(request.postData);writes.push(body);
    const row={id:90+created.length,boarding_house_id:body.boardingHouseId,boarding_house_name:'Garden House',room_number:body.roomNumber,room_type:body.roomType,monthly_rate:body.monthlyRate,capacity:body.capacity,available_slots:body.capacity,description:body.description,status:'available',is_public:body.isPublic,image_urls:[]};created.push(row);return row;
  }
  if(request.method==='PUT'&&/^\/api\/rooms\/\d+$/.test(endpoint)){
    const row=created.find(room=>room.id===Number(endpoint.split('/').at(-1)));
    assert.equal(JSON.parse(request.postData).isPublic,true);
    assert(row?.image_urls.length,'The photo must be uploaded before the listing is published');
    row.is_public=true;
    return row;
  }
  if(endpoint==='/api/images'&&request.method==='POST'){uploads++;if(created.length)created.at(-1).image_urls.push(photo);return {id:500+uploads,file_url:photo};}
  return [];
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  const roomDescription='Sunny room with shared facilities. '+ 'Comfortable furnishings, shared kitchen and quiet study space. '.repeat(24);
  let checks=0;mode='single';created=[];uploads=0;writes=[];setRole('owner');
  async function visit(){await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.rooms-page .dashboard-add-button');}
  async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function fill(name,value){await evaluate(`(()=>{const f=document.querySelector('.add-room-card [name="'+${JSON.stringify(name)}+'"]');f.value=${JSON.stringify(value)};f.dispatchEvent(new Event(f.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);}
  async function layout(label){await check(`owner create room ${label} ${width}x${height}`);checks++;assert(await evaluate(`(()=>{const d=document.querySelector('.add-room-card'),r=d.getBoundingClientRect(),footer=d.querySelector('.room-editor-footer').getBoundingClientRect(),nav=d.querySelector('.room-create-progress').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1&&footer.top>=r.top&&footer.bottom<=r.bottom+1&&nav.left>=r.left&&nav.right<=r.right+1&&d.querySelectorAll('.room-create-progress [aria-current="step"]').length===1;})()`),label+' must fit with a visible step indicator and footer');}
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,role:'owner',full_name:'Alex Owner',email:'owner@example.test'}))});localStorage.setItem('kalirent:tutorials:v1:1:owner','{"introduced":true}');`);
  await visit();await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  const emptyDraft=async()=>assert(await evaluate(`(()=>{const form=document.querySelector('.add-room-card');return ['house','roomNumber','roomType','capacity','roomDescription'].every(name=>form.querySelector('[name="'+name+'"]').value==='')&&!form.querySelector('[name=rate],[name=roomPhotos]')&&!form.querySelector('.room-photo-previews')&&!form.querySelector('.room-create-alert')&&!form.querySelector('.room-photo-warning')&&form.querySelector('[aria-current="step"]').textContent.includes('Room details');})()`),'A fresh room draft must begin with empty room details and defer pricing and photos');
  await emptyDraft();
  await click('.add-room-card .modal-close');
  assert(await evaluate(`!document.querySelector('.add-room-card,[role=alertdialog]')`),'An untouched form must close without confirmation');
  await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  await layout('room details');if([1920,390,320,844].includes(width))await screenshot(`add-room-step-details-${width}`);
  assert(await evaluate(`!document.querySelector('.add-room-card [type="submit"]').disabled`),'Incomplete forms must explain validation when submitted');
  await click('.add-room-card [type="submit"]');await ready('.room-create-alert');
  assert.equal(writes.length,0);assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Select an approved property')`));
  await fill('house','1');await fill('roomNumber','108');await fill('roomType','bedspace');await fill('capacity','5');await fill('roomDescription',roomDescription);
  await click('.room-create-next');await ready('.add-room-card #room-create-step-title:focus');assert.equal(writes.length,0);assert(await evaluate(`!!document.querySelector('.add-room-card [name=rate]')&&!document.querySelector('.add-room-card [name=house],.add-room-card [name=roomPhotos]')&&!document.querySelector('.room-reservation-settings').open`));
  await fill('rate','1000');await click('.room-reservation-settings summary');await fill('newReservationFee','500');await fill('newReservationHours','12');await fill('newReservationPolicy','non_refundable');await fill('newReservationNote','Review the cancellation policy before booking.');await layout('pricing');if([1920,390,320,844].includes(width))await screenshot(`add-room-step-pricing-${width}`);
  await click('.room-create-next');await ready('.room-create-review');assert.equal(writes.length,0);assert(await evaluate(`document.querySelector('.room-create-review').textContent.includes('Garden House')&&document.querySelector('.room-create-review').textContent.includes('5 slots')&&document.querySelector('.room-create-review').textContent.includes('Non-refundable')&&document.querySelector('.room-create-next').textContent.trim()==='Add room'`));
  assert(await evaluate(`document.querySelector('.room-create-next').disabled&&document.querySelector('#room-create-photo-help').textContent.includes('Add at least one photo')`),'A public listing must require a photo');
  assert(await evaluate(`(()=>{const d=document.querySelector('.room-review-disclosure');return !!d&&!d.open&&d.querySelector('summary').textContent.includes('Description');})()`),'Long descriptions start collapsed');
  await click('.room-review-disclosure summary');await layout('expanded description');
  assert(await evaluate(`(()=>{const p=document.querySelector('.room-review-disclosure p');return p.textContent.length>1000&&p.scrollHeight<=p.clientHeight+1;})()`),'Expanded text must use the form body scroll, without a nested scrollbar');
  await click('.room-review-disclosure summary');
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
  await click('.room-create-back');await ready('.add-room-card [name=rate]');assert.equal(await evaluate(`document.querySelector('.add-room-card [name=rate]').value`),'1000');await click('.room-create-back');await ready('.add-room-card [name=house]');assert(await evaluate(`document.querySelector('.add-room-card [name=roomNumber]').value==='108'&&document.querySelector('.add-room-card [name=roomDescription]').value.startsWith('Sunny room with shared facilities.')`));await click('.room-create-next');await ready('.add-room-card [name=rate]');await click('.room-create-next');await ready('.room-create-review');assert.equal(await evaluate(`document.querySelectorAll('.add-room-card .room-photo-previews figure').length`),2,'Going back to edit must preserve selected photos');
  if([1920,390,320].includes(width))await screenshot(`add-room-ready-${width}`);
  await click('.add-room-card [type="submit"]');await ready('.main-content .notice');
  assert.equal(writes.length,1);assert.equal(writes[0].boardingHouseId,1);assert.equal(writes[0].roomNumber,'108');assert.equal(writes[0].capacity,5);
  assert.equal(writes[0].isPublic,false);assert.equal(created[0].is_public,true);
  assert.equal(Number(writes[0].reservationFee),500);assert.equal(Number(writes[0].reservationHoldHours),12);assert.equal(writes[0].reservationRefundPolicy,'non_refundable');
  for(let index=0;index<40&&uploads!==2;index++)await evaluate(`new Promise(resolve=>setTimeout(resolve,30))`);
  assert.equal(uploads,2,'Only the remaining selected photos should upload');assert(await evaluate(`!document.querySelector('.add-room-card')`));
  for(const closeWay of ['x','cancel','backdrop','escape']){
    await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');await emptyDraft();
    await fill('house','1');await fill('roomNumber','draft-202');await fill('roomType','transient');await fill('capacity','4');await fill('roomDescription','Discard this draft');await click('.room-create-next');await ready('.add-room-card [name=rate]');await fill('rate','1800');await click('.room-create-next');await ready('.add-room-card [name=roomPhotos]');
    await evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));const data=new DataTransfer();data.items.add(new File([bytes],'draft.png',{type:'image/png'}));const input=document.querySelector('.add-room-card [name="roomPhotos"]');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await ready('.add-room-card .room-photo-previews img');
    if(closeWay==='escape')await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    else if(closeWay==='backdrop'){
      await evaluate(`document.querySelector('.add-room-card').closest('.details-overlay').click()`);
      assert(await evaluate(`!!document.querySelector('.add-room-card')&&document.querySelectorAll('.add-room-card .room-photo-previews img').length===1`),'Backdrop clicks must preserve the room draft and its photos');
      await click('.add-room-card .modal-close');
    }
    else if(closeWay==='x')await click('.add-room-card .modal-close');
    else {await click('.room-create-back');await ready('.add-room-card [name=rate]');await click('.room-create-back');await ready('.room-create-cancel');await click('.room-create-cancel');}
    const confirmation = 'app-action-confirmation [role="alertdialog"][open]';
    await ready(confirmation);
    assert(await evaluate(`!!document.querySelector('.add-room-card')`),'Closing an edited form must ask for confirmation first');
    if(closeWay==='x'){
      await click(confirmation+' .action-cancel');
      assert(await evaluate(`!document.querySelector('app-action-confirmation')&&document.querySelectorAll('.add-room-card .room-photo-previews img').length===1`),'Continue editing must preserve the current step and photos');
      await click('.add-room-card .modal-close');await ready(confirmation);
      await click(confirmation+' .action-confirm');
      await click('.rooms-page .dashboard-add-button');await ready('.add-room-card [name=roomNumber]');
      assert.equal(await evaluate(`document.querySelector('.add-room-card [name=roomNumber]').value`),'draft-202');
      await click('.room-create-next');await ready('.add-room-card [name=rate]');
      assert.equal(await evaluate(`document.querySelector('.add-room-card [name=rate]').value`),'1800');
      await click('.room-create-next');await ready('.add-room-card .room-photo-previews img');
      await click('.add-room-card .modal-close');await ready(confirmation);
    }
    await click(confirmation+' .room-draft-discard');
    assert(await evaluate(`!document.querySelector('.add-room-card')`),'Discarding the draft must dismiss the form');
    assert.equal(writes.length,1,'Closing a draft must never submit it');
  }
  mode='multiple';await visit();await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  assert.equal(await evaluate(`document.querySelector('.add-room-card [name="house"]').value`),'');
  await click('.add-room-card [type="submit"]');await ready('.room-create-alert');
  await ready('.add-room-card [name=house]:focus');
  assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Select an approved property')`));
  assert.equal(writes.length,1,'A missing property must never create a room');await layout('property validation');
  await fill('house','2');await fill('roomNumber','201');await fill('roomType','single');
  await evaluate(`(()=>{const visibility=document.querySelector('.add-room-card [name=newRoomVisibility]');visibility.selectedIndex=1;visibility.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click('.room-create-next');await ready('.add-room-card [name=rate]');await click('.room-create-next');await ready('.room-create-alert');await ready('.add-room-card [name=rate]:focus');assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('monthly rate')`));assert.equal(writes.length,1);
  await fill('rate','1800');await click('.room-create-next');await ready('.room-create-review');await layout('review without photos');await click('.room-create-next');await ready('.main-content .notice');
  assert.equal(writes.length,2);assert.equal(writes[1].boardingHouseId,2);assert.equal(writes[1].capacity,1);
  assert.equal(created[1].is_public,false);assert.deepEqual(created[1].image_urls,[]);
  assert(await evaluate(`!document.querySelector('.add-room-card')`),'Choosing the missing property must allow the owner to create the room');
  await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  await fill('house','2');await fill('roomNumber','305');await fill('roomType','studio');
  await ready('.add-room-card [name=newRentalMode]');
  assert.equal(await evaluate(`document.querySelector('.add-room-card [name=newRentalMode]').value`),'entire_room');
  await fill('capacity','5');await layout('private studio');
  await click('.room-create-next');await ready('.add-room-card [name=rate]');
  assert(await evaluate(`document.querySelector('.add-room-card [name=rate]').parentElement.textContent.includes('Monthly rent / room')`));
  await fill('rate','8000');await click('.room-create-back');await ready('.add-room-card [name=newRentalMode]');
  await fill('newRentalMode','per_slot');await layout('shared studio');
  await click('.room-create-next');await ready('.add-room-card [name=rate]');
  assert.equal(await evaluate(`document.querySelector('.add-room-card [name=rate]').value`),'');
  assert(await evaluate(`document.querySelector('.add-room-card [name=rate]').parentElement.textContent.includes('Monthly rent / slot')`));
  await click('.add-room-card .modal-close');await ready('app-action-confirmation [open] .room-draft-discard');
  await click('app-action-confirmation [open] .room-draft-discard');
  console.log(`PASS ${width}x${height}: owner creation, rental setup, property validation, photo removal and larger viewing`);
  return checks;
}
module.exports={response,run};

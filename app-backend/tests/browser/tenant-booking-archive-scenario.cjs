const assert=require('node:assert/strict');
let rows=[];
function reset(){
  rows=['completed','cancelled','pending','confirmed','expired','rejected'].map((status,index)=>({
    id:index+1,booking_reference:'BK-ARCHIVE-'+(index+1),room_number:String(101+index),room_type:'bedspace',
    boarding_house_name:'Garden House',owner_id:1,tenant_id:2,monthly_rate:1500,move_in_date:'2026-10-01',
    move_out_date:null,number_of_occupants:1,tenant_archive_eligible:[0,1,5].includes(index),
    tenant_has_payment_history:true,tenant_archive_block_reason:index===4?'Resolve the payment review or refund before archiving.':null,
    tenant_archived_at:index===5?'2026-11-15T00:00:00Z':null,status,
  }));
}
function response(endpoint,request){
  if(endpoint==='/api/bookings/mine/archive'){
    const body=JSON.parse(request.postData);assert.equal(body.confirmAction,true);
    for(const selected of body.bookings){const record=rows.find(row=>row.id===selected.id);assert.equal(record.status,selected.expectedStatus);assert(record.tenant_archive_eligible);record.tenant_archived_at=body.archived?'2026-11-16T00:00:00Z':null;}
    return {archived:body.archived,bookings:body.bookings.map(selected=>({id:selected.id,tenant_archived_at:rows.find(row=>row.id===selected.id).tenant_archived_at}))};
  }
  if(endpoint==='/api/bookings')return rows;
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,owner}){
  reset();let checks=0;
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,id:2,role:'tenant',full_name:'Maria Santos'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');
  await check(`tenant archive active list ${width}x${height}`);checks++;
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),5);
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-actions .tenant-archive-booking').length`),2);
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-archive-blocked').length`),1);
  await evaluate(`document.querySelector('.tenant-booking-actions .tenant-archive-booking').click()`);await ready('.tenant-archive-dialog');
  await check(`tenant archive confirmation ${width}x${height}`);checks++;
  assert(await evaluate(`document.activeElement.classList.contains('tenant-archive-keep') && document.querySelector('.tenant-bookings-card').hasAttribute('inert')`));
  assert(await evaluate(`(()=>{const dialog=document.querySelector('.tenant-archive-dialog').getBoundingClientRect(),close=document.querySelector('.tenant-archive-dialog .tenant-booking-close').getBoundingClientRect();return close.width>=44&&close.height>=44&&dialog.right-close.right>=10&&dialog.right-close.right<=15&&close.top-dialog.top>=10&&close.top-dialog.top<=15;})()`),'Close control must stay at the top-right with a 44px touch target');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:4,y:4,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:4,y:4,button:'left',clickCount:1});
  assert(await evaluate(`!!document.querySelector('.tenant-archive-dialog')`),'Outside click must not close the confirmation');
  if([1920,390,320,844].includes(width))await screenshot(`tenant-booking-archive-confirm-${width}`);
  await evaluate(`document.querySelector('.tenant-archive-confirm').click()`);await ready('.tenant-booking-success');
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),4);
  await evaluate(`document.querySelectorAll('.tenant-archive-tabs button')[1].click()`);await ready('.tenant-archive-booking');
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),2);
  await check(`tenant archived list ${width}x${height}`);checks++;
  if([1920,390,320,844].includes(width))await screenshot(`tenant-booking-archived-${width}`);
  await evaluate(`document.querySelector('.tenant-booking-select-all').click()`);await ready('.tenant-bulk-archive');
  await evaluate(`document.querySelector('.tenant-bulk-archive').click()`);await ready('.tenant-archive-dialog');
  assert(await evaluate(`document.querySelector('#tenant-archive-title').textContent.includes('Restore 2 bookings')`));
  await evaluate(`document.querySelector('.tenant-archive-confirm').click()`);await ready('.tenant-booking-empty');
  await check(`tenant empty archive ${width}x${height}`);checks++;
  await evaluate(`document.querySelectorAll('.tenant-archive-tabs button')[0].click()`);await ready('.tenant-booking-row');
  assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),6);
  await evaluate(`document.querySelector('.tenant-room-link').click()`);await ready('.tenant-booking-dialog');
  assert(await evaluate(`!!document.querySelector('.tenant-booking-dialog footer .tenant-archive-booking')`),'Finished record details must offer archive');
  await check(`tenant archive detail action ${width}x${height}`);checks++;
  return checks;
}
module.exports={response,run};

const assert=require('node:assert/strict');
let sent=[],rejectNext=false,heldFailure,notifyHeld;
function holdFailure(complete){heldFailure=complete;notifyHeld?.();notifyHeld=null;}
function waitForHeldFailure(){return heldFailure?Promise.resolve():new Promise(resolve=>{notifyHeld=resolve;});}
function failure(request){if(rejectNext&&request.method==='POST'&&new URL(request.url).pathname==='/api/bookings'){rejectNext=false;return {status:409,body:{message:'You already have a pending booking request for this room and these dates.'}};}}
function response(endpoint,request,photo){
  if(endpoint==='/api/rooms')return [0,50000].map((fee,index)=>({id:index+1,owner_id:1,room_number:String(101+index),room_type:'bedspace',boarding_house_name:'Garden House',monthly_rate:2000,capacity:5,available_slots:4,status:'available',image_urls:[photo],barangay:'Tigayon',municipality:'Kalibo',province:'Aklan',property_rules:'Quiet hours after 10 PM. Respect shared spaces.',deposit_months:1,reservation_fee_cents:String(fee),reservation_hold_hours:24,reservation_refund_policy:'non_refundable',reservation_policy_note:'Please review before requesting.'}));
  if(endpoint==='/api/rooms/waitlist/mine'||endpoint==='/api/rooms/saved')return {roomIds:[]};
  if(endpoint==='/api/bookings'&&request.method==='POST'){sent.push(JSON.parse(request.postData));return {id:sent.length,booking_reference:'BK-FLOW-'+sent.length};}
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  setRole('tenant','');sent=[];rejectNext=false;heldFailure=null;notifyHeld=null;let checks=0;
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await evaluate(`localStorage.setItem('bhms_token','booking-fixture');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:2,role:'tenant',full_name:'Booking Tenant',email:'booking@example.test',email_verified_at:'2026-11-01T00:00:00Z'}))});`);
  await send('Page.navigate',{url:origin+'/browse'});await ready('.room-card');
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const input=async(selector,value)=>{await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);};
  const bounds=async label=>{
    await check(label+' '+width+'x'+height);checks++;
    assert(await evaluate(`(()=>{const d=document.querySelector('.booking-request-card'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1&&f.top>=r.top&&f.bottom<=r.bottom+1;})()`),label+' must fit the viewport with accessible footer');
  };
  for(const index of [0,1]){
    const paid=index===1,before=sent.length;
    await click(`.room-card:nth-child(${index+1}) .book`);await ready('.booking-move-in');
    assert(await evaluate(`!document.querySelector('.browse-feedback-notice')`),'An earlier success toast must not cover the new booking form');
    assert(await evaluate(`!document.querySelector('.booking-request-card app-upfront-costs,.booking-request-card .reservation-quote,.booking-request-card [name=rulesAccepted],.booking-request-card img')&&document.querySelector('.booking-next').disabled`));
    await bounds('move-in first');if(index===0)await screenshot('booking-move-in-only-'+width);
    await input('[name=moveInDate]','2030-12-01');
    if(paid){await input('[name=leaseDurationType]','open_ended');await ready('.open-ended-note');assert(await evaluate(`!document.querySelector('[name=lengthOfStay]')`));}
    else await input('[name=lengthOfStay]','3');
    await input('[name=bookingNotes]','Please keep this note.');await click('.purpose-field button:nth-child(2)');await ready('.booking-next:not(:disabled)');
    // Enter/submit from the initial form must advance without sending a booking.
    await evaluate(`document.querySelector('.booking-request-card form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`);await ready('.booking-review');assert.equal(sent.length,before);
    assert(await evaluate(`document.querySelector('.booking-stay-review').textContent.includes('Dec 1, 2030')&&document.querySelector('.booking-stay-review').textContent.includes('Working professional')&&document.querySelector('.booking-submit').disabled&&!!document.querySelector('.booking-request-card app-upfront-costs')`));
    assert.equal(await evaluate(`!!document.querySelector('.reservation-quote')`),paid);
    await bounds('booking costs and rules review');if(paid)await screenshot('booking-review-costs-'+width);
    await click('.booking-back');await ready('.booking-move-in');assert(await evaluate(`document.querySelector('[name=moveInDate]').value==='2030-12-01'&&document.querySelector('[name=bookingNotes]').value==='Please keep this note.'&&document.querySelectorAll('.purpose-field button')[1].getAttribute('aria-pressed')==='true'`));
    await click('.booking-next');await ready('.booking-review');await click('.terms-link');await ready('.rules-modal');assert(await evaluate(`document.querySelector('.booking-request-card').inert`));
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});await ready('.booking-review');assert(await evaluate(`!document.querySelector('.rules-modal')&&document.activeElement.matches('.terms-link')`));
    await click('[name=rulesAccepted]');
    if(paid){assert(await evaluate(`document.querySelector('.booking-submit').disabled`));await click('[name=reservationAccepted]');}
    await ready('.booking-submit:not(:disabled)');
    rejectNext=true;await click('.booking-submit');await ready('.booking-loading-overlay');await waitForHeldFailure();
    assert(await evaluate(`(()=>{const d=document.querySelector('.booking-loading-overlay'),r=d.getBoundingClientRect(),p=d.querySelector('.booking-loading-panel').getBoundingClientRect(),spinner=d.querySelector('.booking-loading-spinner');return d.textContent.includes('Sending booking request')&&d.getAttribute('role')==='status'&&getComputedStyle(spinner).animationName.includes('booking-loading-turn')&&p.left>=0&&p.right<=innerWidth+1&&p.top>=0&&p.bottom<=innerHeight+1&&r.height>0&&document.querySelector('.request-form').inert&&document.querySelector('.booking-submit').disabled;})()`),'Sending indicator must animate, fit the screen and protect the form while the response is pending');
    await check('Booking sending indicator '+width+'x'+height);checks++;if(index===0)await screenshot('booking-loading-'+width);
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});assert(await evaluate(`!!document.querySelector('.booking-loading-overlay')`),'Escape must not close a booking during submission');
    await heldFailure();heldFailure=null;await ready('.booking-error-dialog[open]');assert(await evaluate(`!document.querySelector('.booking-loading-overlay')`),'Loading must finish before the error popup appears');
    assert(await evaluate(`(()=>{const d=document.querySelector('.booking-error-dialog'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return d.matches(':modal')&&d.textContent.includes('You already have a pending booking request')&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&f.bottom<=r.bottom+1&&d.scrollWidth<=d.clientWidth+1&&document.querySelector('.booking-request-card').inert&&document.activeElement.matches('.booking-error-return');})()`),'Error popup must be prominent, fit the screen and receive focus');
    assert.equal(sent.length,before,'Failed requests must not be recorded as sent');await check('Booking error popup '+width+'x'+height);checks++;
    if(index===0)await screenshot('booking-error-popup-'+width);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:1,y:1,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:1,y:1,button:'left',clickCount:1});assert(await evaluate(`!!document.querySelector('.booking-error-dialog[open]')`),'Outside clicks must not dismiss the error');
    if(index===0){await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});}else await click('.booking-error-return');
    await ready('.booking-submit:not(:disabled)');assert(await evaluate(`!document.querySelector('.booking-error-dialog')&&!!document.querySelector('.booking-review')&&document.querySelector('[name=rulesAccepted]').checked&&!document.querySelector('.booking-request-card').inert`),'Dismissing an error must preserve the reviewed booking and consent');checks++;
    await evaluate(`document.querySelector('.booking-submit').click();document.querySelector('.booking-submit')?.click()`);await ready('.browse-feedback-notice');
    assert(await evaluate(`!document.querySelector('.booking-request-card')`));assert.equal(sent.length,before+1);
    assert.deepEqual(sent.at(-1),{...(paid?{reservationAccepted:true,reservationQuote:{feeCents:50000,policy:'non_refundable',note:'Please review before requesting.',holdHours:24}}:{}),roomId:index+1,moveInDate:'2030-12-01',numberOfOccupants:1,lengthOfStayMonths:paid?null:3,isOpenEnded:paid,primaryPurpose:'working_professional',notes:'Please keep this note.',houseRulesAccepted:true});checks++;
    await ready('.booking-sent-card');assert(await evaluate(`document.querySelector('.booking-sent-card').textContent.includes('No payment is due yet')&&document.querySelector('.booking-sent-reference').textContent.includes('BK-FLOW-')`));
    assert(await evaluate(`(()=>{const d=document.querySelector('.booking-sent-card'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&f.bottom<=r.bottom+1&&d.scrollWidth<=d.clientWidth+1;})()`),'Submission confirmation and controls must fit the viewport');checks++;
    await screenshot('booking-request-sent-'+width);await click('.booking-sent-card .modal-close');
  }
  console.log('PASS move-in and review booking steps at '+width+'x'+height);return checks;
}
module.exports={response,run,failure,holdFailure};

const assert = require('node:assert/strict');
let role = 'tenant',
  row,
  posts = [],
  mode = 'browse',
  balancePending = false,
  fullyPaid = false;
const room = {
  id: 8,
  owner_id: 1,
  boarding_house_id: 1,
  room_number: 'T1',
  room_type: 'transient',
  boarding_house_name: 'Garden House',
  monthly_rate: 0,
  nightly_rate_cents: 100000,
  capacity: 4,
  available_slots: 4,
  status: 'available',
  image_urls: [],
  barangay: 'Estancia',
  municipality: 'Kalibo',
  province: 'Aklan',
  reservation_fee_cents: 100000,
  reservation_hold_hours: 2,
  reservation_refund_policy: 'refundable',
  reservation_policy_note: '',
  check_in_time: '14:00',
  check_out_time: '12:00',
};
function response(endpoint, request) {
  if (endpoint === '/api/rooms') return [room];
  if (endpoint === '/api/rooms/8/availability')
    return { available: true, nightlyRateCents: 100000 };
  if (endpoint === '/api/rooms/mine') return [room];
  if (endpoint === '/api/rooms/waitlist/mine' || endpoint === '/api/rooms/saved')
    return { roomIds: [] };
  if (endpoint === '/api/bookings' && request.method === 'POST') {
    const b = JSON.parse(request.postData);
    posts.push(b);
    assert.equal(b.numberOfOccupants,2);assert.equal(b.arrivalTime,'16:30');assert.equal(b.stayDays,3);assert.equal(b.moveOutDate,undefined);
    assert.equal(b.nightlyRateCents, 100000);
    assert.equal(b.reservationQuote.holdHours, 2);
    return {};
  }
  if (endpoint === '/api/bookings') return mode === 'details' ? [row] : [];
  if (endpoint === '/api/leases') return [];
  if (endpoint === '/api/bookings/1') return row;
  if (endpoint === '/api/bookings/1/reservation')
    return {
      ...row,
      can_manage: role === 'owner',
      payments: [{ id: 5, payment_status: 'paid' }],
      history: [],
    };
  if (endpoint === '/api/bookings/1/transient')
    return {
      ...row,
      paid_cents: fullyPaid ? 300000 : 100000,
      balance_cents: fullyPaid ? 0 : 200000,
      refund_due_cents: 0,
      can_manage: role === 'owner',
      payments: balancePending
        ? [{ id: 6, payment_for: 'transient_balance', payment_status: 'pending' }]
        : [],
      history: [],
    };
  if (endpoint === '/api/bookings/1/transient/balance/record' && request.method === 'POST') {
    const b = JSON.parse(request.postData);
    assert.equal(b.amount, 2000);
    assert.equal(b.receivedConfirmed, true);
    assert.equal(b.confirmAction, true);
    posts.push(b);
    fullyPaid = true;
    return {};
  }
  if(endpoint==='/api/bookings/1/transient/check-in'&&request.method==='POST'){
    assert(fullyPaid);assert(JSON.parse(request.postData).confirmAction);posts.push({checkIn:true});row.status='checked_in';return {};
  }
  if (endpoint === '/api/bookings/1/transient/check-out' && request.method === 'POST') {
    assert(JSON.parse(request.postData).confirmAction);
    posts.push({ complete: true });
    row.status = 'completed';
    return {};
  }
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  let checks = 0;
  posts = [];
  mode = 'browse';
  role = 'tenant';
  balancePending = false;
  fullyPaid = false;
  async function login(next, tab = '') {
    role = next;
    setRole(next, tab);
    await evaluate(
      `localStorage.setItem('bhms_token','transient-fixture');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: next === 'owner' ? 1 : 2, role: next, full_name: next === 'owner' ? 'Garden Owner' : 'Stay Guest', email: next + '@example.test', email_verified_at: '2026-11-01T00:00:00Z' }))});`,
    );
  }
  const click = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const input = (selector, value) =>
    evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  const layout = async (label) => {
    await check(label + ' ' + width + 'x' + height);
    checks++;
    assert(
      await evaluate(
        `(()=>{const d=document.querySelector('.add-room-card,.booking-request-card,.owner-booking-details,.tenant-booking-dialog');if(!d)return false;const r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1;})()`,
      ),
      'Transient dialog must fit the viewport',
    );
  };
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');localStorage.removeItem('bhms_rooms_cache');sessionStorage.clear()`);setRole('tenant','');await send('Page.navigate',{url:origin});await ready('.home-room-card');await click('.home-room-card');await ready('.public-room-modal[open]');assert(await evaluate(`document.querySelector('.public-room-modal').textContent.includes('Daily price / room')&&document.querySelector('.public-room-modal').textContent.includes('/ day')&&!document.querySelector('.public-room-modal').textContent.includes('Monthly rent')`));await check('Public transient pricing '+width);checks++;await click('.public-room-modal .modal-close');
  await login('owner','rooms');await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'});await ready('.rooms-page .dashboard-add-button');await click('.rooms-page .dashboard-add-button');await ready('.add-room-card');
  await input('[name=house]','1');await input('[name=roomNumber]','T2');await input('[name=roomType]','transient');await input('[name=capacity]','4');await click('.room-create-next');await ready('[name=rate]');
  assert(await evaluate(`!document.querySelector('[name=depositMonths],[name=newReservationFee],[name=checkInTime],[name=checkOutTime]')&&document.querySelector('.add-room-card').textContent.includes('Daily price')`));await input('[name=rate]','1000');
  assert(await evaluate(`(()=>{const e=document.querySelector('[name=newTransientReservationHours]');return e.selectedOptions[0].textContent.includes('4 hours')&&[...e.options].map(o=>o.textContent.split(' ')[0]).join(',')==='2,4,6,12';})()`));checks++;
  await evaluate(`(()=>{const e=document.querySelector('[name=newTransientReservationHours]');e.selectedIndex=2;e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await layout('Owner transient pricing');if(width===390)await screenshot('owner-transient-pricing-'+width);
  await click('.room-create-next');await ready('.room-create-review');assert(await evaluate(`document.querySelector('.room-create-review').textContent.includes('4 guests')&&document.querySelector('.room-create-review').textContent.includes('6 hours')&&!document.querySelector('.room-create-review').textContent.includes('Check-in / check-out')`));await layout('Owner transient review');await click('.add-room-card .modal-close');
  await login('tenant');
  await send('Page.navigate', { url: origin + '/browse' });
  await ready('.room-card');
  assert(await evaluate(`document.querySelector('.room-card').textContent.includes('/ day')`));
  await click('.room-card .book');
  await ready('.booking-move-in');
  assert(
    await evaluate(
      `!!document.querySelector('[name=arrivalTime]')&&!!document.querySelector('[name=stayDays]')&&!document.querySelector('[name=moveOutDate],[name=leaseDurationType]')`,
    ),
  );
  await input('[name=moveInDate]', '2099-12-01');
  await input('[name=arrivalTime]','16:30');await input('[name=stayDays]','3');
  const pickerFits=async kind=>{
    const layout=await evaluate(`(()=>{const d=document.querySelector('.booking-schedule-dialog[open]'),r=d.getBoundingClientRect(),f=d.querySelector('.schedule-actions').getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:d.scrollWidth,width:d.clientWidth,footerTop:f.top,footerBottom:f.bottom};})()`);
    assert(layout.left>=0&&layout.right<=width+1&&layout.top>=0&&layout.bottom<=height+1&&layout.scroll<=layout.width+1&&layout.footerTop>=layout.top&&layout.footerBottom<=layout.bottom+1,kind+' picker must fit the viewport with visible Done and Cancel: '+JSON.stringify(layout));checks++;
  };
  await click('[name=moveInDate]');await ready('.booking-schedule-dialog[open][data-kind=date]');await pickerFits('Date');
  await click('.schedule-month [aria-label="Previous month"]');assert(await evaluate(`document.querySelector('.schedule-month strong').textContent==='November 2099'`));await click('.schedule-month [aria-label="Next month"]');
  await click('[data-date="2099-12-02"]');
  if(width===390||width===320)await screenshot('booking-date-popup-'+width);
  await click('.schedule-cancel');assert(await evaluate(`document.querySelector('[name=moveInDate]').value==='2099-12-01'&&!!document.querySelector('.booking-request-card')&&!document.querySelector('.booking-schedule-dialog[open]')`),'Cancel must preserve the saved date and the booking form');
  await click('[name=moveInDate]');await ready('.booking-schedule-dialog[open]');await click('[data-date="2099-12-01"]');await click('.schedule-done');
  await click('[name=arrivalTime]');await ready('.booking-schedule-dialog[open][data-kind=time]');await pickerFits('Time');
  await evaluate(`document.querySelectorAll('.schedule-hour')[3].click();document.querySelectorAll('.schedule-minute')[30].click();document.querySelectorAll('.schedule-period')[1].click()`);
  if(width===390||width===320)await screenshot('booking-time-popup-'+width);
  await click('.schedule-done');assert(await evaluate(`document.querySelector('[name=arrivalTime]').value==='4:30 pm'&&!document.querySelector('.booking-schedule-dialog[open]')`),'The selected time must display AM/PM');
  await click('[name=arrivalTime]');await ready('.booking-schedule-dialog[open]');await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
  assert(await evaluate(`!!document.querySelector('.booking-request-card')&&!document.querySelector('.booking-schedule-dialog[open]')`),'Escape must close only the picker');
  await input('[name=guests]', '5');
  assert(await evaluate(`document.querySelector('[name=guests]').getAttribute('aria-invalid')==='true'&&document.querySelector('#booking-guests-error').textContent.includes('Maximum capacity: 4 guests.')&&document.querySelector('.booking-next').disabled`),'Exceeding capacity must show the room limit below Guests and prevent review');
  if(width===390)await screenshot('booking-capacity-warning-'+width);
  await input('[name=guests]', '2');
  assert(await evaluate(`!document.querySelector('#booking-guests-error')`),'Correcting the guest count must clear its warning');
  await layout('Transient dates');
  await click('.booking-next');
  await ready('.booking-review');
  assert.equal(posts.length, 0);
  assert(
    await evaluate(
      `document.querySelector('.booking-stay-review').textContent.includes('3 days')&&document.querySelector('.booking-stay-review').textContent.includes('3,000')&&document.querySelector('.booking-stay-review').textContent.includes('2,000')`,
    ),
  );
  await layout('Transient price review');
  if (width === 390) await screenshot('transient-request-review-' + width);
  await click('[name=reservationAccepted]');
  await click('[name=rulesAccepted]');
  await click('.booking-submit');
  await ready('.browse-feedback-notice');
  assert.equal(posts.length, 1);
  mode = 'details';
  const checkIn=require('../../src/features/payments/rent-reminders').manilaToday(),checkOut=new Date(Date.parse(checkIn+'T00:00:00Z')+3*86400000).toISOString().slice(0,10);
  row = {
    ...room,
    id: 1,
    room_id: 8,
    tenant_id: 2,
    tenant_name: 'Stay Guest',
    tenant_email: 'guest@example.test',
    booking_reference: 'BK-TRANSIENT-FIXTURE',
    stay_type: 'transient',tenant_scheduled:true,
    stay_nights: 3,
    stay_total_cents: 300000,
    nightly_rate_cents: 100000,
    move_in_date: checkIn,
    move_out_date: checkOut,
    number_of_occupants: 2,
    status: 'confirmed',
    room_status: 'available',
    reservation_state: 'paid',
    reservation_credit_cents: 100000,
    reservation_credit_month: null,
    deposit_amount: 0,
    deposit_months: 0,
    created_at: '2026-11-01T00:00:00Z',
    reservation_account_name: 'Garden Owner',
    reservation_account_number: '09171234567',
  };
  row.status='awaiting_payment';row.reservation_state='unpaid';row.reservation_hold_hours=6;
  row.reservation_expires_at=new Date(Date.now()+6*3600000).toISOString();
  await login('tenant','bookings');await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-payment-deadline');
  assert(await evaluate(`document.querySelector('.tenant-payment-deadline').textContent.includes('PHT')&&document.querySelector('.tenant-payment-deadline').textContent.includes('remaining')`));
  await check('Transient payment deadline in My bookings '+width);checks++;
  await click('.tenant-booking-row');await ready('.reservation-countdown');
  assert(await evaluate(`document.querySelector('.reservation-card').textContent.includes('Philippine time')&&document.querySelector('.reservation-countdown').textContent.includes('remaining')`));
  await layout('Transient tenant payment deadline');if(width===390)await screenshot('transient-payment-deadline-'+width);
  row.status='confirmed';row.reservation_state='paid';
  await login('owner', 'bookings');
  await send('Page.navigate', { url: origin + '/dashboard?tab=bookings' });
  await ready('.booking-record,.booking-mobile-card');
  await evaluate(
    `(()=>{const row=[...document.querySelectorAll('.booking-record,.booking-mobile-card')].find(e=>e.getClientRects().length);row.click();})()`,
  );
  await ready('.short-stay');
  await layout('Transient owner payment summary');
  assert(
    await evaluate(
      `document.querySelector('.short-stay').textContent.includes('Remaining balance')&&document.querySelector('.short-stay').textContent.includes('2,000')`,
    ),
  );
  await evaluate(
    `[...document.querySelectorAll('.short-actions button')].find(b=>b.textContent.includes('Record received balance')).click()`,
  );
  await ready('.short-editor');
  assert(await evaluate(`document.querySelector('.short-editor [type=submit]').disabled`));
  await click('.short-editor input[type=checkbox]');
  await click('.short-editor [type=submit]');
  await ready('app-action-confirmation dialog[open]');
  await check('Transient payment confirmation ' + width);
  checks++;
  assert.equal(posts.length, 1);
  await click('app-action-confirmation .action-confirm');
  await ready('.short-check-in:not(:disabled)');await click('.short-check-in');await ready('.short-editor');await click('.short-editor [type=submit]');await ready('app-action-confirmation dialog[open]');await click('app-action-confirmation .action-confirm');
  await ready('.short-stay > .short-actions:not(:has(.short-check-in))');
  await evaluate(
    `[...document.querySelectorAll('.short-actions button')].find(b=>b.textContent.includes('Check out')).click()`,
  );
  await ready('.short-editor');
  await click('.short-editor [type=submit]');
  await ready('app-action-confirmation dialog[open]');
  await click('app-action-confirmation .action-confirm');
  await ready('.short-stay');
  assert.equal(posts.length, 4);
  assert.equal(row.status, 'completed');
  await layout('Completed transient stay');
  console.log('PASS transient booking and payments ' + width + 'x' + height);
  return checks;
}
module.exports = { response, run };

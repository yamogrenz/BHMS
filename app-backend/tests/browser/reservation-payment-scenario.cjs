const assert = require('node:assert/strict');
let row,
  role = 'tenant',
  writes = [];
function response(endpoint, request) {
  if (endpoint === '/api/bookings' && request.method === 'GET') return [row];
  if(endpoint==='/api/bookings/1/reservation/cancellation')return {allowed:true,blocked_reason:'',booking_reference:row.booking_reference,room_name:'Room 101',property_name:row.boarding_house_name,move_in_date:row.move_in_date,payment_status:row.status==='confirmed'?'verified':'unpaid',paid_cents:row.status==='confirmed'?50000:0,refund_cents:row.status==='confirmed'?50000:0,retained_cents:0,has_pending_payment:false,policy:row.reservation_refund_policy,policy_note:row.reservation_policy_note,consequence:row.status==='confirmed'?'The verified refund due will be PHP 500.00. Cancellation does not send or mark money as refunded.':'No payment has been verified or submitted. Cancel immediately; no owner approval is needed. If you already transferred money, submit proof for review after cancellation.',quote_token:'reviewed-cancellation'};
  if (endpoint === '/api/bookings/1' && request.method === 'PUT') {
    const body=JSON.parse(request.postData);
    assert.equal(body.status,'rejected');
    assert.equal(body.declineReason,'The requested arrival is unavailable.');
    writes.push(body);
    row={...row,status:'rejected',reservation_state:'cancelled',decline_reason:body.declineReason};
    return row;
  }
  if (/^\/api\/bookings\/\d+\/reservation$/.test(endpoint))
    return {
      ...row,
      can_manage: role !== 'tenant',
      payments: row.status === 'payment_review' ? [{ id: 99, payment_status: 'pending' }] : [],
      history: [],
    };
  if (endpoint.endsWith('/reservation/cancel') && request.method === 'POST') {
    const body = JSON.parse(request.postData);
    assert(body.confirmAction && body.note.length >= 5);
    assert.equal(body.cancellationQuote,'reviewed-cancellation');
    writes.push(body);
    row = { ...row, status: 'cancelled', reservation_state: 'cancelled' };
    return { saved: true };
  }
  if (endpoint.endsWith('/reservation/review') && request.method === 'POST') {
    const body = JSON.parse(request.postData);
    assert(body.receivedConfirmed && body.confirmAction && body.amount === 500);
    writes.push(body);
    row = {
      ...row,
      status: 'confirmed',
      reservation_state: 'paid',
      reservation_credit_cents: 50000,
      reservation_credit_month: '2099-12-01',
    };
    return { saved: true };
  }
  if (endpoint === '/api/leases') return [];
}
async function run({
  send,
  evaluate,
  ready,
  check,
  screenshot,
  origin,
  width,
  height,
  bookings,
  setRole,
}) {
  let checks = 0;
  writes = [];
  for (const currentRole of ['tenant', 'owner']) {
    role = currentRole;
    row = {
      ...bookings[0],
      id: 1,
      tenant_id: 2,
      owner_id: 1,
      move_in_date: '2099-12-01',
      status: role === 'tenant' ? 'awaiting_payment' : 'payment_review',
      reservation_fee_cents: 50000,
      reservation_credit_cents: 0,
      reservation_refund_policy: 'refundable',
      reservation_hold_hours: 24,
      reservation_policy_note: 'Cancel before move-in for a full refund.',
      reservation_state: role === 'tenant' ? 'unpaid' : 'under_review',
      reservation_expires_at: '2099-11-30T10:00:00Z',
      reservation_review_due_at: '2099-11-30T10:00:00Z',
    };
    setRole(role, 'bookings');
    await evaluate(
      `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: role === 'tenant' ? 2 : 1, role, full_name: role === 'tenant' ? 'Jamie Tenant' : 'Garden Owner', email: role + '@example.test' }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=bookings' });
    await ready(role === 'tenant' ? '.tenant-booking-row' : '.owner-bookings-card');
    if (role === 'tenant') {
      assert(await evaluate(`!document.querySelector('.tenant-booking-actions .tenant-message')`), 'Messaging belongs inside details');
      await evaluate(`document.querySelector('.tenant-booking-actions .tenant-danger').click()`);
    }
    else {
      await ready('.booking-record,.booking-mobile-card');
      await evaluate(
        `(()=>{const rows=[...document.querySelectorAll('.booking-record,.booking-mobile-card')];const row=rows.find(el=>el.getClientRects().length);if(!row)throw Error('No owner booking row');row.click();})()`,
      );
    }
    await ready('app-reservation-payment .reservation-card h3');
    assert(
      await evaluate(
        `document.querySelector('app-reservation-payment').textContent.includes('500')`,
      ),
    );
    await check('Reservation ' + role + ' details ' + width + 'x' + height);
    checks++;
    assert(
      await evaluate(
        `(()=>{const el=document.querySelector('.reservation-card');return el.scrollWidth<=el.clientWidth+1;})()`,
      ),
      'Reservation card must fit',
    );
    if (role === 'tenant') {
      await ready('.cancellation-reason textarea');
      assert.equal(writes.length, 0, 'The list Cancel action only opens the cancellation summary');
      assert(await evaluate(`document.querySelector('app-booking-cancellation').textContent.includes('Keep reservation')&&document.querySelector('app-booking-cancellation').textContent.includes('No payment on record')&&document.querySelector('app-action-confirmation .action-confirm').disabled`));
      await evaluate(
        `(()=>{const t=document.querySelector('.cancellation-reason textarea');t.value='My move-in plans changed';t.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    } else {
      await evaluate(
        `[...document.querySelectorAll('.reservation-actions button')].find(b=>b.textContent.includes('Confirm payment received')).click()`,
      );
      await ready('.reservation-editor input[type=checkbox]');
      assert(
        await evaluate(
          `document.querySelector('.reservation-editor .reservation-actions button').disabled`,
        ),
      );
      await evaluate(`document.querySelector('.reservation-editor input[type=checkbox]').click()`);
    }
    if(role!=='tenant')await evaluate(`document.querySelector('.reservation-editor .reservation-actions button').click()`);
    await ready('app-action-confirmation dialog[open]');
    assert(
      await evaluate(
        `(()=>{const d=document.querySelector('app-action-confirmation dialog');return d.matches(':modal')&&d.getBoundingClientRect().width<=innerWidth;})()`,
      ),
    );
    await check('Reservation ' + role + ' confirmation ' + width + 'x' + height);
    checks++;
    if (width === 390) await screenshot('reservation-' + role + '-confirmation-' + width);
    await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
    await ready('.reservation-card [role=status]');
    assert(
      await evaluate(
        `document.querySelector('app-reservation-payment').textContent.includes(${JSON.stringify(role==='tenant'?'Reservation cancelled.':'Funds verified.')})`,
      ),
    );
    checks++;
    if(role==='owner'){
      await ready('.reservation-cancel');await evaluate(`document.querySelector('.reservation-cancel').click()`);await ready('app-booking-cancellation dialog[open]');await ready('.cancellation-summary');
      assert(await evaluate(`!document.querySelector('.reservation-editor')&&document.querySelector('app-booking-cancellation').textContent.includes('fully refunded to the tenant')&&document.querySelector('.cancellation-reason').textContent.includes('Shared with the tenant')`),'Accepted owner cancellation must use its own popup with the correct recipient and refund terms');
      await check('Owner accepted cancellation popup '+width+'x'+height);checks++;
      assert(await evaluate(`(()=>{const r=document.querySelector('app-booking-cancellation dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;})()`));
      if(width===390)await screenshot('owner-booking-cancellation-'+width);await evaluate(`document.querySelector('app-booking-cancellation .action-cancel').click()`);await ready('.reservation-cancel');
    }
  }
  assert.equal(writes.length, 2);
  // A decline needs an explicit reason, visible to the tenant, on phone and desktop.
  role='owner';row={...row,status:'pending',reservation_state:'requested',reservation_credit_cents:0};
  await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});
  await ready('.booking-record,.booking-mobile-card');
  await evaluate(`(()=>{[...document.querySelectorAll('.booking-record,.booking-mobile-card')].find(el=>el.getClientRects().length).click();})()`);
  await ready('.owner-booking-reject');
  await ready('.reservation-card[data-status="pending"]');
  assert(await evaluate(`(()=>{const c=document.querySelector('.reservation-card');return !c.querySelector('.reservation-cancel,.reservation-editor,app-booking-cancellation')&&c.textContent.includes("Applied to the tenant's first rent")&&c.textContent.includes('After you accept, the tenant has')&&c.querySelector('.reservation-badge').textContent.includes('Awaiting your acceptance')&&!c.querySelector('details').open&&!!document.querySelector('.owner-booking-approve,.owner-booking-accept');})()`),'Pending owner booking must keep only its payment summary and acceptance/rejection controls');
  await check('Owner pending booking summary '+width+'x'+height);checks++;if(width===390)await screenshot('owner-pending-booking-summary-'+width);
  await evaluate(`document.querySelector('.owner-booking-reject').click()`);
  await ready('.booking-decline-reason textarea');
  assert(await evaluate(`document.querySelector('app-action-confirmation .action-confirm').disabled`));
  assert.equal(writes.length,2);
  await evaluate(`(()=>{const e=document.querySelector('.booking-decline-reason textarea');e.value='The requested arrival is unavailable.';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await ready('app-action-confirmation .action-confirm:not(:disabled)');
  await check('Owner booking decline reason '+width+'x'+height);checks++;
  assert(await evaluate(`(()=>{const d=document.querySelector('app-action-confirmation dialog'),r=d.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1;})()`));
  if(width===390)await screenshot('booking-decline-reason-'+width);
  await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
  await ready('.flow-reason');
  assert.equal(writes.length,3);
  assert(await evaluate(`document.querySelector('.flow-reason').textContent.includes('The requested arrival is unavailable.')`));checks++;
  console.log('PASS reservation payment controls ' + width + 'x' + height);
  return checks;
}
module.exports = { response, run };

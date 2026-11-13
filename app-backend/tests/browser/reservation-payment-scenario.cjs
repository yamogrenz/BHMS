const assert = require('node:assert/strict');
let row,
  role = 'tenant',
  writes = [];
function response(endpoint, request) {
  if (endpoint === '/api/bookings' && request.method === 'GET') return [row];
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
    if (role === 'tenant') await evaluate(`document.querySelector('.tenant-booking-row').click()`);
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
      await evaluate(
        `[...document.querySelectorAll('.reservation-actions button')].find(b=>b.textContent.includes('Cancel reservation')).click()`,
      );
      await ready('.reservation-editor textarea');
      await evaluate(
        `(()=>{const t=document.querySelector('.reservation-editor textarea');t.value='My move-in plans changed';t.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    } else {
      await evaluate(
        `[...document.querySelectorAll('.reservation-actions button')].find(b=>b.textContent.includes('Verify payment')).click()`,
      );
      await ready('.reservation-editor input[type=checkbox]');
      assert(
        await evaluate(
          `document.querySelector('.reservation-editor .reservation-actions button').disabled`,
        ),
      );
      await evaluate(`document.querySelector('.reservation-editor input[type=checkbox]').click()`);
    }
    await evaluate(
      `document.querySelector('.reservation-editor .reservation-actions button').click()`,
    );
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
        `document.querySelector('app-reservation-payment').textContent.includes('Saved.')`,
      ),
    );
    checks++;
  }
  assert.equal(writes.length, 2);
  console.log('PASS reservation payment controls ' + width + 'x' + height);
  return checks;
}
module.exports = { response, run };

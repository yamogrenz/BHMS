const assert = require('node:assert/strict');
let role = 'tenant',
  read = new Set(),
  detailRequests = 0,
  refunds = 0;
const notificationId = () => ({ tenant: 1, owner: 2, admin: 3 })[role];
function reset() {
  read = new Set();
  detailRequests = 0;
  refunds = 0;
}
function response(endpoint, request, fixtures) {
  const { accounts, payments, photo } = fixtures;
  if (endpoint === '/api/dashboard/revision')
    return Object.fromEntries(
      [
        'users',
        'properties',
        'rooms',
        'bookings',
        'visits',
        'payments',
        'leases',
        'maintenance',
        'billingDay',
      ].map((key) => [key, String(refunds)]),
    );
  // Keep the server read-state check independent of local fallback reminders.
  if (endpoint === '/api/payments/reminders') return [];
  if (endpoint === '/api/notifications/read') {
    for (const id of JSON.parse(request.postData).ids) read.add(id);
    return { ok: true };
  }
  if (endpoint === '/api/notifications')
    return [
      {
        id: notificationId(),
        tab: role === 'admin' ? 'users' : 'bookings',
        message: role === 'admin' ? 'A new owner registered' : 'Your booking was reviewed',
        target: { type: role === 'admin' ? 'user' : 'booking', recordId: role === 'admin' ? 2 : 1 },
        createdAt: new Date().toISOString(),
        read: read.has(notificationId()),
      },
    ];
  if (endpoint === '/api/users')
    return {
      records: Array.from({ length: 52 }, (_, i) => {
        const base = accounts[i % accounts.length];
        const { business_documents, government_id_image, permit_image, ...safe } = base;
        return { ...safe, id: i + 1, document_count: base.role === 'owner' ? 6 : 0 };
      }),
      page: 1,
      pageSize: 100,
      total: 52,
    };
  if (/^\/api\/users\/\d+$/.test(endpoint) && request.method === 'GET') {
    detailRequests++;
    return accounts.find((account) => account.id === Number(endpoint.split('/').at(-1)));
  }
  if (endpoint === '/api/payments/1/refund') {
    const body = JSON.parse(request.postData);
    assert(body.confirmRefund && body.reason.length >= 5);
    refunds++;
    return { id: 1, payment_status: 'refunded' };
  }
  const payment = {
    ...payments[0],
    payment_status: refunds ? 'refunded' : 'paid',
    paid_at: '2026-10-30T04:00:00Z',
    proof_image: photo,
    history: [
      { id: 1, action: 'submitted', to_status: 'pending', created_at: '2026-10-01T02:00:00Z' },
      {
        id: 2,
        action: 'status_changed',
        to_status: 'paid',
        created_at: '2026-10-30T04:00:00Z',
        actor_name: 'Alex Owner',
        note: 'Receipt verified.',
      },
      ...(refunds
        ? [
            {
              id: 3,
              action: 'status_changed',
              to_status: 'refunded',
              created_at: new Date().toISOString(),
              actor_name: 'Alex Owner',
              note: 'Transferred back to tenant.',
            },
          ]
        : []),
    ],
  };
  if (endpoint === '/api/payments') return [payment];
  if (endpoint === '/api/payments/1') return payment;
  if (endpoint === '/api/auth/forgot-password')
    return {
      message: 'If an active account matches this email, a six-digit code will be sent.',
      challenge: 'c'.repeat(43),
    };
  if (endpoint === '/api/auth/verify-reset-code')
    return { message: 'Email verified. Choose your new password.', token: 'v'.repeat(43) };
  if (endpoint === '/api/auth/reset-password')
    return { message: 'Your password has been changed. Sign in again on each device.' };
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  reset();
  let checks = 0;
  async function start(nextRole, tab) {
    role = nextRole;
    setRole(role, tab);
    const user = {
      id: role === 'admin' ? 99 : role === 'owner' ? 1 : 2,
      role,
      full_name: 'Browser verification',
      email: 'browser@example.test',
    };
    await evaluate(
      `localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});localStorage.setItem('bhms_token','browser-test');`,
    );
    await send('Page.navigate', { url: origin + '/dashboard' + (tab ? '?tab=' + tab : '') });
    await ready('app-dashboard');
  }
  await start('tenant', 'overview');
  await ready('.tenant-overview');
  await check('Tenant overview ' + width);
  checks++;
  assert.equal(
    await evaluate(`document.querySelectorAll('.tenant-overview-metrics article').length`),
    4,
  );
  await evaluate(`document.querySelector('[aria-label^="Open notifications,"]').click()`);
  await ready('.toolbar-alert-record');
  assert(await evaluate(`document.querySelector('.toolbar-alert-list .is-unread')!==null`));
  await evaluate(
    `[...document.querySelectorAll('.toolbar-panel button')].find(button=>button.textContent.includes('Mark all as read')).click()`,
  );
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert(read.has(1), 'Read state must reach the server');
  await start('tenant', 'overview');
  await evaluate(`document.querySelector('[aria-label^="Open notifications,"]').click()`);
  await ready('.toolbar-alert-record');
  assert(
    await evaluate(`document.querySelector('.toolbar-alert-record').textContent.includes('Your booking was reviewed') && !document.querySelector('.toolbar-alert-list .is-unread')`),
    'A new browser session must retain server read state',
  );
  checks++;
  await start('owner', 'payments');
  await ready('.owner-payments-card');
  await ready('.owner-payment-record');
  await evaluate(`document.querySelector('.owner-payment-record').click()`);
  await ready('.payment-history');
  await evaluate(`document.querySelector('.payment-history summary').click()`);
  assert(
    await evaluate(
      `document.querySelector('.payment-history').textContent.includes('Receipt verified.')&&document.querySelector('.payment-history').open&&!!document.querySelector('.payment-refund-trigger')`,
    ),
  );
  await check('Payment audit card ' + width);
  checks++;
  await evaluate(`document.querySelector('.payment-refund-trigger').click()`);
  await ready('.refund-form-dialog[open]');
  await evaluate(`const reason=document.querySelector('#refund-form-reason');reason.value='Transferred back to tenant.';reason.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.refund-returned-consent input').click()`);
  assert.equal(refunds,0,'Opening and filling the refund form must not record a refund');
  await evaluate(`document.querySelector('.refund-form-continue').click()`);
  await ready('.action-confirmation[open]');
  assert.equal(refunds,0,'Refund requires the final confirmation');
  await evaluate(`document.querySelector('.action-confirmation .editor-confirm-action').click()`);
  await ready('.payment-history');
  for (let i = 0; i < 30 && refunds === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(refunds, 1);
  await check('Refund history ' + width);
  checks++;
  await start('admin', 'users');
  await ready('.users-records');
  assert.equal(detailRequests, 0, 'Directory loading must not fetch identity documents');
  await evaluate(
    `const nodes=[...document.querySelectorAll('[aria-label^="View account details for Alex"]')];nodes.find(node=>node.getBoundingClientRect().width>0).click()`,
  );
  await ready('.account-document-open');
  assert.equal(detailRequests, 1, 'Only the opened owner account loads verification documents');
  await check('On-demand account documents ' + width);
  checks++;
  await screenshot('system-account-details-' + width);
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear()`);
  await send('Page.navigate', { url: origin + '/auth/forgot-password' });
  await ready('.recovery-card form');
  await evaluate(
    `const field=document.querySelector('.recovery-card input');field.value='tenant@example.test';field.dispatchEvent(new Event('input',{bubbles:true}))`,
  );
  await evaluate(`document.querySelector('.recovery-card form').requestSubmit()`);
  await ready('.recovery-card [name="code"]');
  assert.equal(
    await evaluate(`!!document.querySelector('.recovery-card [name="password"]')`),
    false,
  );
  await check('Password recovery ' + width);
  checks++;
  await evaluate(
    `const code=document.querySelector('.recovery-card [name="code"]');code.value='123456';code.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.recovery-card form').requestSubmit()`,
  );
  await ready('.recovery-card [name="password"]');
  await check('Password verification ' + width);
  await screenshot('otp-recovery-' + width);
  await evaluate(
    `document.querySelectorAll('.recovery-card input').forEach(field=>{field.value='a-long-test-password';field.dispatchEvent(new Event('input',{bubbles:true}))})`,
  );
  await evaluate(`document.querySelector('.recovery-card form').requestSubmit()`);
  await ready('.recovery-success');
  assert(await evaluate(`location.hash===''`));
  await check('Reset password ' + width);
  checks++;
  console.log(
    'PASS ' +
      width +
      'x' +
      height +
      ': overview, shared notifications, payment history/refunds, private account documents, recovery',
  );
  return checks;
}
module.exports = { run, response };

const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const keys = [
  'JWT_SECRET',
  'NODE_ENV',
  'PUBLIC_APP_URL',
  'PUBLIC_API_URL',
  'PAYMONGO_LIVE_ENABLED',
  'PAYMONGO_PLATFORM_SECRET_KEY',
  'PAYMONGO_PLATFORM_ACCOUNT_ID',
  'PAYMONGO_PLATFORM_WEBHOOK_SECRET',
  'PAYMENT_CREDENTIAL_ENCRYPTION_KEY',
  'PAYMONGO_LINK_POLICY_SELECTION',
];
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
const passwordHash = bcrypt.hashSync('test-password', 4);
let row,
  calls,
  queries,
  invitation,
  activation,
  methods,
  hook,
  pending,
  failure,
  duplicate,
  inactive;
const result = (rows) => ({ rows, rowCount: rows.length });
const query = async (sql, values = []) => {
  queries.push({ sql, values });
  if (sql.startsWith('SELECT id,password_hash'))
    return result(inactive ? [] : [{ id: values[0], password_hash: passwordHash }]);
  if (sql.startsWith('SELECT id,email'))
    return result(inactive ? [] : [{ id: 7, email: 'owner+rent@example.test' }]);
  if (sql.startsWith('SELECT id,full_name'))
    return result([{ id: 7, full_name: 'Owner', email: 'owner+rent@example.test' }]);
  if (sql.startsWith('SELECT owner_id FROM owner_linked'))
    return result(row?.invitation_id === values[0] ? [{ owner_id: 7 }] : []);
  if (sql.startsWith('SELECT * FROM owner_linked'))
    return result(row && Number(values[0]) === 7 && values[1] === row.livemode ? [{ ...row }] : []);
  if (sql.startsWith('INSERT INTO owner_linked')) {
    if (row) return result([]);
    row = {
      owner_id: values[0],
      livemode: values[1],
      parent_account_id: values[2],
      invitation_email: values[3],
      invitation_status: 'creating',
      active: true,
      gcash_enabled: false,
    };
    return result([{ ...row }]);
  }
  if (sql.startsWith('SELECT a.id')) return result(pending ? [{ id: 'pending' }] : []);
  if (sql.includes("SET invitation_status='unknown'")) {
    row.invitation_status = 'unknown';
    return result([]);
  }
  if (sql.startsWith('UPDATE owner_linked_payment_accounts SET invitation_id')) {
    if (duplicate) throw Object.assign(new Error('already bound'), { code: '23505' });
    Object.assign(row, { invitation_id: values[2], invitation_status: values[3] });
    if (values.length > 4)
      Object.assign(row, {
        linked_account_id: values[4],
        activation_status: values[5],
        gcash_enabled: values[6],
        encrypted_webhook_secret: values[7],
        webhook_id: values[8],
      });
    return result([]);
  }
  if (sql.includes('SET active=FALSE')) row.active = false;
  if (sql.includes('SET active=TRUE')) row.active = true;
  if (sql.includes('SET gcash_enabled=FALSE') && row) row.gcash_enabled = false;
  return result([]);
};
require.cache[require.resolve('../../src/shared/http-helpers')] = {
  id: require.resolve('../../src/shared/http-helpers'),
  filename: require.resolve('../../src/shared/http-helpers'),
  loaded: true,
  exports: { db: { query, connect: async () => ({ query, release() {} }) } },
};
const provider = require('../../src/features/payments/paymongo');
const linked = require('../../src/features/payments/linked-accounts');
const vault = require('../../src/features/payments/credential-vault');
const {
  resolveOwnerConfig,
  resolveAttemptConfig,
} = require('../../src/features/payments/merchant-config');
const { clearMerchantMutationLimits } = require('../../src/features/payments/merchant-rate-limit');
const api = provider.api;
let server, origin;
before(async () => {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.post('/platform', express.raw({ type: 'application/json' }), linked.platformWebhook);
  app.use(express.json());
  app.use('/merchant', require('../../src/features/payments/linked-accounts.routes'));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  clearMerchantMutationLimits();
  Object.assign(process.env, {
    JWT_SECRET: 'linked-test-jwt',
    NODE_ENV: 'test',
    PUBLIC_APP_URL: 'https://rooms.example',
    PUBLIC_API_URL: 'https://api.example',
    PAYMONGO_LIVE_ENABLED: 'true',
    PAYMONGO_PLATFORM_SECRET_KEY: 'sk_live_platformTestOnly',
    PAYMONGO_PLATFORM_ACCOUNT_ID: 'org_platform123',
    PAYMONGO_PLATFORM_WEBHOOK_SECRET: 'platform-secret-test-only',
    PAYMENT_CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString('base64'),
  });
  delete process.env.PAYMONGO_LINK_POLICY_SELECTION;
  row = null;
  calls = [];
  queries = [];
  activation = 'activated';
  methods = ['gcash'];
  pending = false;
  failure = null;
  duplicate = false;
  inactive = false;
  invitation = {
    id: 'lr_invitation123',
    parent_account_id: 'org_platform123',
    child_account_id: 'org_linked123',
    account_type: 'merchant',
    email: 'owner+rent@example.test',
    request_type: 'association',
    status: 'pending',
  };
  hook = {
    id: 'hook_child123',
    type: 'webhook',
    attributes: {
      url: 'https://api.example/api/payments/webhooks/paymongo/linked/7/live',
      status: 'enabled',
      livemode: true,
      events: [
        'checkout_session.payment.paid',
        'merchant.activated',
        'merchant.declined',
        'capability_request.completed',
        'capability_request.declined',
      ],
      secret_key: 'child-signature-test-only',
    },
  };
  provider.api = async (config, path, payload) => {
    calls.push({ config, path, payload });
    if (failure === path) throw Error('private upstream details');
    if (path.endsWith('/invites'))
      return { results: [{ success: true, linking_request: { ...invitation } }] };
    if (path.startsWith('/v2/linking_requests/')) return { ...invitation };
    if (path.startsWith('/v2/accounts/'))
      return { id: 'org_linked123', type: 'merchant', activation_status: activation };
    if (path.endsWith('/payment_methods')) return methods;
    if (path === '/v1/webhooks') return payload ? hook : [];
    throw Error('Unexpected provider call ' + path);
  };
});
after(async () => {
  provider.api = api;
  await new Promise((resolve) => server.close(resolve));
  for (const key of keys)
    saved[key] === undefined ? delete process.env[key] : (process.env[key] = saved[key]);
});
const request = (suffix = '', method = 'GET', body, role = 'owner', sub = 7) =>
  fetch(origin + '/merchant' + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt.sign({ sub, role }, process.env.JWT_SECRET)}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
const invite = () => request('', 'POST', { password: 'test-password', consent: true });
async function ready() {
  await invite();
  invitation.status = 'accepted';
  return linked.refreshOwner(7);
}
async function parentEvent(type = 'linking_request.accepted', mutate = {}) {
  const body = JSON.stringify({
    data: { attributes: { type, livemode: true, data: { ...invitation, ...mutate } } },
  });
  const t = String(Math.floor(Date.now() / 1000)),
    li = crypto
      .createHmac('sha256', process.env.PAYMONGO_PLATFORM_WEBHOOK_SECRET)
      .update(`${t}.${body}`)
      .digest('hex');
  return fetch(origin + '/platform', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Paymongo-Signature': `t=${t},li=${li}` },
    body,
  });
}
test('owners see safe status and never platform credentials or signing secrets', async () => {
  await ready();
  const response = await request();
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.connected, true);
  assert.equal(value.source, 'platform');
  assert(!JSON.stringify(value).includes('sk_live'));
  assert(!JSON.stringify(value).includes('signature-test'));
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
test('invitation uses the registered owner email, platform credential and no Account-ID', async () => {
  const response = await invite();
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.connected, false);
  assert.match(value.signupUrl, /owner%2Brent%40example.test/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].config.secretKey, 'sk_live_platformTestOnly');
  assert.equal(calls[0].config.linkedAccountId, undefined);
  assert.deepEqual(calls[0].payload, {
    invites: [{ email: 'owner+rent@example.test', account_type: 'merchant' }],
  });
});
test('cannot substitute another owner, linked ID or API key through self-service', async () => {
  for (const extra of [
    { ownerId: 8 },
    { linkedAccountId: 'org_other123' },
    { secretKey: 'sk_live_unsafe' },
  ])
    assert.equal(
      (await request('', 'POST', { password: 'test-password', consent: true, ...extra })).status,
      400,
    );
  assert.equal(calls.length, 0);
});
test('invitation requires password, consent and an active account', async () => {
  assert.equal((await request('', 'POST', { password: 'wrong', consent: true })).status, 403);
  assert.equal((await request('', 'POST', { password: 'test-password' })).status, 400);
  inactive = true;
  assert.equal((await invite()).status, 403);
  assert.equal(calls.length, 0);
});
test('only administrators list/invite/recover other owners; tenants cannot onboard', async () => {
  for (const role of ['owner', 'tenant', 'guest'])
    assert.equal((await request('/owners', 'GET', undefined, role)).status, 403);
  assert.equal((await request('/owners', 'GET', undefined, 'admin', 1)).status, 200);
  assert.equal(
    (
      await request(
        '/owners/7/invite',
        'POST',
        { password: 'test-password', consent: true },
        'admin',
        1,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request('', 'POST', { password: 'test-password', consent: true }, 'tenant', 2)).status,
    403,
  );
});
test('an existing pending invite is reused without a duplicate provider request', async () => {
  await invite();
  await invite();
  assert.equal(calls.length, 1);
});
test('invitation timeout is held for explicit administrator recovery', async () => {
  failure = '/v2/linking_requests/invites';
  assert.equal((await invite()).status, 502);
  assert.equal(row.invitation_status, 'unknown');
  failure = null;
  assert.equal((await invite()).status, 409);
  assert.equal(calls.length, 1);
  const response = await request(
    '/owners/7/refresh',
    'POST',
    { password: 'test-password', invitationId: 'lr_invitation123' },
    'admin',
    1,
  );
  assert.equal(response.status, 200);
  assert.equal(row.invitation_id, 'lr_invitation123');
});
test('test-mode invitations are blocked because PayMongo does not persist them', async () => {
  process.env.PAYMONGO_PLATFORM_SECRET_KEY = 'sk_test_platformTestOnly';
  assert.equal((await invite()).status, 503);
  assert.equal(calls.length, 0);
});
test('accepted invitation alone never enables payments before activation', async () => {
  await invite();
  invitation.status = 'accepted';
  activation = 'pending';
  const value = await linked.refreshOwner(7);
  assert.equal(value.connected, false);
  assert.equal(value.gcashEnabled, false);
  assert(!calls.some((call) => call.path.endsWith('/payment_methods')));
});
test('activated merchant still needs GCash approval', async () => {
  await invite();
  invitation.status = 'accepted';
  methods = ['qrph'];
  const value = await linked.refreshOwner(7);
  assert.equal(value.connected, false);
  assert.match(value.setupMessage, /GCash activation/);
});
test('verified child hooks and capabilities use the parent key with the correct Account-ID', async () => {
  assert.equal((await ready()).connected, true);
  for (const call of calls.filter((call) => call.path.startsWith('/v1/'))) {
    assert.equal(call.config.linkedAccountId, 'org_linked123');
    assert.equal(call.config.secretKey, 'sk_live_platformTestOnly');
  }
  assert(row.encrypted_webhook_secret);
  assert(!row.encrypted_webhook_secret.includes('signature-test'));
  const config = await resolveOwnerConfig(7);
  assert.equal(config.linkedAccountId, 'org_linked123');
  assert.equal(config.webhookSecret, 'child-signature-test-only');
});
for (const mismatch of [
  'email',
  'parent_account_id',
  'account_type',
  'request_type',
  'child_account_id',
])
  test(`rejects provider invitation mismatch: ${mismatch}`, async () => {
    await invite();
    invitation.status = 'accepted';
    invitation[mismatch] = 'wrong';
    await assert.rejects(linked.refreshOwner(7));
    assert.equal(await resolveOwnerConfig(7), null);
  });
test('payment recipient cannot change after onboarding, and one linked account cannot bind twice', async () => {
  await ready();
  invitation.child_account_id = 'org_other123';
  await assert.rejects(linked.refreshOwner(7));
  assert.equal(row.linked_account_id, 'org_linked123');
  invitation.child_account_id = 'org_linked123';
  duplicate = true;
  await assert.rejects(linked.refreshOwner(7));
  assert(queries.some((q) => q.sql === 'ROLLBACK'));
});
test('repeated signed parent callbacks re-read provider state instead of trusting callback fields', async () => {
  await invite();
  invitation.status = 'accepted';
  assert.equal((await parentEvent()).status, 200);
  assert.equal((await parentEvent('linking_request.declined', { status: 'declined' })).status, 200);
  assert.equal(row.invitation_status, 'accepted');
  assert.equal((await linked.summary(7)).connected, true);
});
test('invalid parent signatures cause no provider or database work', async () => {
  const response = await fetch(origin + '/platform', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Paymongo-Signature': 't=0,li=bad' },
    body: '{}',
  });
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
  assert.equal(queries.length, 0);
});
test('unknown or wrong-platform invitation callbacks fail closed', async () => {
  await invite();
  assert.equal(
    (await parentEvent('linking_request.accepted', { parent_account_id: 'org_other123' })).status,
    400,
  );
  assert.equal(
    (await parentEvent('linking_request.accepted', { id: 'lr_unknown123' })).status,
    503,
  );
  assert.equal(row.gcash_enabled, false);
});
test('capability removal and declined account disable new checkout after verification', async () => {
  await ready();
  methods = [];
  await linked.refreshOwner(7);
  assert.equal(await resolveOwnerConfig(7), null);
  methods = ['gcash'];
  activation = 'declined';
  await linked.refreshOwner(7);
  assert.equal(await resolveOwnerConfig(7), null);
});
test('pending checkouts prevent disabling; disabled account can still reconcile its pinned attempts', async () => {
  await ready();
  pending = true;
  assert.equal((await request('', 'DELETE', { password: 'test-password' })).status, 409);
  assert.equal(row.active, true);
  pending = false;
  assert.equal((await request('', 'DELETE', { password: 'test-password' })).status, 200);
  assert.equal(await resolveOwnerConfig(7), null);
  assert.equal(
    (
      await resolveAttemptConfig({
        owner_id: 7,
        livemode: true,
        linked_account_id: 'org_linked123',
        parent_account_id: 'org_platform123',
      })
    ).linkedAccountId,
    'org_linked123',
  );
});
test('re-enable verifies the same invitation instead of creating a replacement', async () => {
  await ready();
  row.active = false;
  const count = calls.filter((call) => call.path.endsWith('/invites')).length;
  assert.equal(
    (await request('/enable', 'POST', { password: 'test-password', consent: true })).status,
    200,
  );
  assert.equal(calls.filter((call) => call.path.endsWith('/invites')).length, count);
});
test('signing-secret storage rejects wrong encryption keys, mode, parent and child identity', async () => {
  await ready();
  const platform = provider.platformConfig();
  for (const changed of [
    { linked_account_id: 'org_other123' },
    { livemode: false },
    { parent_account_id: 'org_other123' },
  ])
    assert.equal(linked.configFromRow({ ...row, ...changed }, platform), null);
  process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  assert.equal(await resolveOwnerConfig(7), null);
});
test('provider failures and duplicate binding errors never leak secret responses', async () => {
  await invite();
  invitation.status = 'accepted';
  failure = '/v2/accounts/org_linked123';
  const response = await request('/refresh', 'POST', {});
  assert.equal(response.status, 502);
  assert(!JSON.stringify(await response.json()).includes('private upstream'));
});
test('failed re-verification disables cached checkout readiness', async () => {
  await ready();
  failure = '/v2/accounts/org_linked123';
  await assert.rejects(linked.refreshOwner(7));
  assert.equal(await resolveOwnerConfig(7), null);
});
test('webhook encryption has fresh nonces and authenticates owner identity and tampering', () => {
  const value = { webhookSecret: 'private-test-signature' };
  const first = vault.seal(7, value),
    second = vault.seal(7, value);
  assert.notEqual(first, second);
  assert.deepEqual(vault.unseal(7, first), value);
  assert.throws(() => vault.unseal(8, first));
  const parts = first.split('.');
  parts[2] = Buffer.alloc(16).toString('base64');
  assert.throws(() => vault.unseal(7, parts.join('.')));
});

const assert = require('node:assert/strict');
const { test,before,after,beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { randomBytes } = require('crypto');
const names = ['JWT_SECRET','NODE_ENV','PUBLIC_APP_URL','PUBLIC_API_URL','PAYMONGO_LIVE_ENABLED','PAYMENT_CREDENTIAL_ENCRYPTION_KEY','PAYMONGO_OWNER_7_SECRET_KEY','PAYMONGO_OWNER_7_WEBHOOK_SECRET'];
const original = Object.fromEntries(names.map(name => [name,process.env[name]]));
process.env.JWT_SECRET = 'merchant-settings-test-jwt';
let stored,queries,pending,providerCalls,providerFailure,hooks,duplicate,userInactive;
const secretKey = 'sk_test_ownerSeven';
const signingSecret = 'whsk_privateSigningSecret';
const password = 'Owner-only-test-password';
const passwordHash = bcrypt.hashSync(password,4);
const query = async (sql,values = []) => {
  queries.push({ sql,values });
  const result = rows => ({ rows,rowCount:rows.length });
  if (sql.startsWith('SELECT owner_id,encrypted_credentials')) return result(stored && Number(values[0]) === stored.owner_id ? [stored] : []);
  if (sql.startsWith('SELECT id,password_hash FROM users')) return result(!userInactive && Number(values[0]) === 7 ? [{ id:7,password_hash:passwordHash }] : []);
  if (sql.startsWith('SELECT a.credential_fingerprint') || sql.startsWith('SELECT a.id FROM payment_gateway_attempts')) return result(pending);
  if (sql.startsWith('INSERT INTO owner_payment_accounts(owner_id,encrypted_credentials')) {
    if (duplicate) throw Object.assign(new Error('Duplicate key'),{ code:'23505' });
    stored = { owner_id:Number(values[0]),encrypted_credentials:values[1],credential_fingerprint:values[2],livemode:values[3],active:true,verified_at:new Date().toISOString() }; return result([stored]);
  }
  if (sql.startsWith('INSERT INTO owner_payment_accounts(owner_id,active)')) { stored = { owner_id:Number(values[0]),active:false,encrypted_credentials:null }; return result([stored]); }
  return result([]);
};
require.cache[require.resolve('../../src/shared/http-helpers')] = { id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{ db:{ query,connect:async () => ({ query,release() {} }) } } };
const provider = require('../../src/features/payments/paymongo');
const vault = require('../../src/features/payments/credential-vault');
const { resolveOwnerConfig } = require('../../src/features/payments/merchant-config');
const { clearMerchantMutationLimits } = require('../../src/features/payments/merchant-rate-limit');
const api = provider.api;
let server,origin;
before(async () => {
  const app = express(); app.set('trust proxy','loopback'); app.use(express.json()); app.use('/merchant',require('../../src/features/payments/merchant-settings.routes.js'));
  server = await new Promise(resolve => { const listening = app.listen(0,'127.0.0.1',() => resolve(listening)); }); origin = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  clearMerchantMutationLimits();
  Object.assign(process.env,{ NODE_ENV:'test',PUBLIC_APP_URL:'http://localhost:4200',PUBLIC_API_URL:'https://merchant-test.example',PAYMONGO_LIVE_ENABLED:'false',PAYMENT_CREDENTIAL_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64') });
  delete process.env.PAYMONGO_OWNER_7_SECRET_KEY; delete process.env.PAYMONGO_OWNER_7_WEBHOOK_SECRET;
  stored = null; queries = []; pending = []; providerCalls = []; providerFailure = false; duplicate = false; userInactive = false;
  hooks = [{ id:'hook_seven',type:'webhook',attributes:{ url:'https://merchant-test.example/api/payments/webhooks/paymongo/7',events:['checkout_session.payment.paid'],status:'enabled',livemode:false,secret_key:signingSecret } }];
  provider.api = async (config,path,payload) => { providerCalls.push({ key:config.secretKey,path,payload }); if (providerFailure) throw new Error('Upstream private failure details'); return hooks; };
});
after(async () => { provider.api = api; await new Promise(resolve => server.close(resolve)); for (const name of names) original[name] === undefined ? delete process.env[name] : process.env[name] = original[name]; });
const request = (method = 'GET',body,role = 'owner',sub = 7,extraHeaders = {}) => fetch(origin+'/merchant',{ method,headers:{ 'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({ role,sub },process.env.JWT_SECRET)}`,...extraHeaders },body:body ? JSON.stringify(body) : undefined });
const connect = (overrides = {},role = 'owner',sub = 7,headers) => request('POST',{ secretKey,password,ownsAccount:true,...overrides },role,sub,headers);

test('returns only safe owner-scoped status and an owner-specific HTTPS webhook URL', async () => {
  const result = await (await request()).json(); assert.equal(result.ownerId,7); assert.equal(result.connected,false); assert.equal(result.canConfigure,true);
  assert.equal(result.webhookUrl,'https://merchant-test.example/api/payments/webhooks/paymongo/7'); assert(!JSON.stringify(result).includes(secretKey));
});
test('only owners can read or modify their merchant connection; unauthenticated callers are blocked', async () => {
  for (const role of ['tenant','guest','admin']) { assert.equal((await request('GET',undefined,role)).status,403); assert.equal((await connect({},role)).status,403); }
  assert.equal((await fetch(origin+'/merchant')).status,401); assert.equal(providerCalls.length,0);
});
test('requires current account password and active owner account before contacting the provider', async () => {
  assert.equal((await connect({ password:'incorrect' })).status,403); userInactive = true; assert.equal((await connect()).status,403); assert.equal(providerCalls.length,0);
});
test('requires a valid secret key and explicit ownership confirmation', async () => {
  for (const payload of [{ secretKey:'pk_test_publickey' },{ ownsAccount:false },{ secretKey:'not-a-key' }]) assert.equal((await connect(payload)).status,400);
  assert.equal(providerCalls.length,0);
});
test('fails closed when the public HTTPS backend URL or secure encryption storage is missing', async () => {
  process.env.PUBLIC_API_URL = 'http://localhost:5000'; assert.equal((await connect()).status,503);
  process.env.PUBLIC_API_URL = 'https://merchant-test.example'; process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY = 'invalid'; assert.equal((await connect()).status,503); assert.equal(providerCalls.length,0);
});
test('rejects live credentials while live checkout is disabled', async () => { assert.equal((await connect({ secretKey:'sk_live_liveOwnerKey' })).status,400); assert.equal(providerCalls.length,0); });
test('rejects insecure production credential submissions', async () => {
  process.env.NODE_ENV = 'production'; assert.equal((await connect()).status,400); assert.equal(providerCalls.length,0);
});
test('verifies an existing correctly configured webhook using GET only, encrypts both secrets, and does not create a charge', async () => {
  const response = await connect({ ownerId:99,accountNumber:'09999999999' }); assert.equal(response.status,200);
  const result = await response.json(); assert.equal(result.ownerId,7); assert.equal(result.connected,true); assert.equal(result.mode,'test');
  assert.deepEqual(providerCalls,[{ key:secretKey,path:'/v1/webhooks',payload:undefined }]);
  assert.equal(stored.owner_id,7); assert(!stored.encrypted_credentials.includes(secretKey)); assert(!stored.encrypted_credentials.includes(signingSecret));
  assert.deepEqual(vault.unseal(7,stored.encrypted_credentials),{ secretKey,webhookSecret:signingSecret });
  assert(!JSON.stringify(result).includes(secretKey)); assert(!JSON.stringify(result).includes(signingSecret));
  assert.equal((await resolveOwnerConfig(7)).secretKey,secretKey); assert.equal(await resolveOwnerConfig(8),null);
});
test('does not accept another owner id, webhook URL, disabled webhook, wrong event or wrong mode', async () => {
  for (const override of [{ url:'https://merchant-test.example/api/payments/webhooks/paymongo/8' },{ status:'disabled' },{ events:['payment.paid'] },{ livemode:true }]) {
    const saved = { ...hooks[0].attributes }; Object.assign(hooks[0].attributes,override); assert.equal((await connect()).status,400); hooks[0].attributes = saved;
  }
  assert.equal(stored,null);
});
test('does not save credentials when no matching webhook or signing secret is available', async () => {
  hooks = []; assert.equal((await connect()).status,400); hooks = [{ type:'webhook',attributes:{ url:'https://merchant-test.example/api/payments/webhooks/paymongo/7',status:'enabled',livemode:false,events:['checkout_session.payment.paid'] } }];
  assert.equal((await connect()).status,400); assert.equal(stored,null);
});
test('sanitizes provider failures without exposing supplied secrets or private upstream errors', async () => {
  providerFailure = true; const response = await connect(); assert.equal(response.status,502); const body = await response.text(); assert(!body.includes(secretKey)); assert(!body.includes('private failure')); assert.equal(stored,null);
});
test('locks the owner account before saving and blocks a merchant switch while payments are pending', async () => {
  pending = [{ credential_fingerprint:'existing-merchant-fingerprint' }]; assert.equal((await connect()).status,409); assert.equal(stored,null); assert.equal(queries.at(-1).sql,'ROLLBACK');
  assert(queries.some(query => query.sql.includes('FROM users') && query.sql.includes('FOR UPDATE')));
});
test('allows refreshing signing secrets for the same key while a checkout is pending', async () => {
  await connect(); pending = [{ credential_fingerprint:stored.credential_fingerprint }]; hooks[0].attributes.secret_key = 'whsk_rotatedSigningSecret';
  assert.equal((await connect()).status,200); assert.equal(vault.unseal(7,stored.encrypted_credentials).webhookSecret,'whsk_rotatedSigningSecret');
});
test('does not allow the same API key to be connected to different owners', async () => { duplicate = true; assert.equal((await connect()).status,409); assert.equal(queries.at(-1).sql,'ROLLBACK'); });
test('encrypted credentials use fresh nonces and are authenticated against owner id and tampering', () => {
  const one = vault.seal(7,{ secretKey }),two = vault.seal(7,{ secretKey }); assert.notEqual(one,two); assert.throws(() => vault.unseal(8,one));
  const pieces = one.split('.'); const bytes = Buffer.from(pieces[3],'base64'); bytes[0] ^= 1; pieces[3] = bytes.toString('base64'); assert.throws(() => vault.unseal(7,pieces.join('.')));
});
test('disconnecting requires a password and blocks all outstanding checkouts', async () => {
  await connect(); assert.equal((await request('DELETE',{ password:'incorrect' })).status,403); pending = [{ id:'held-checkout' }];
  assert.equal((await request('DELETE',{ password })).status,409); assert.equal(stored.active,true);
});
test('disconnect suppresses old environment credentials instead of silently reconnecting a merchant', async () => {
  await connect(); process.env.PAYMONGO_OWNER_7_SECRET_KEY = secretKey; process.env.PAYMONGO_OWNER_7_WEBHOOK_SECRET = signingSecret;
  const response = await request('DELETE',{ password }); assert.equal(response.status,200); assert.equal((await response.json()).connected,false);
  assert.equal(stored.active,false); assert.equal(stored.encrypted_credentials,null); assert.equal(await resolveOwnerConfig(7),null);
});
test('wrong encryption key fails closed without falling back to another account', async () => {
  await connect(); process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString('base64'); assert.equal(await resolveOwnerConfig(7),null);
});
test('rate limits repeated merchant password/credential attempts without contacting PayMongo', async () => {
  for (let index=0;index<10;index++) assert.equal((await connect({ password:'incorrect' })).status,403);
  const response = await connect(); assert.equal(response.status,429); assert(response.headers.get('Retry-After')); assert.equal(providerCalls.length,0);
});

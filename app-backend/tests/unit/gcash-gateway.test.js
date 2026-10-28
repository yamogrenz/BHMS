const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const envNames = ['PAYMONGO_PLATFORM_SECRET_KEY','PAYMONGO_PLATFORM_ACCOUNT_ID','PAYMONGO_PLATFORM_WEBHOOK_SECRET','PAYMENT_CREDENTIAL_ENCRYPTION_KEY','JWT_SECRET','PUBLIC_APP_URL','PUBLIC_API_URL','PAYMONGO_LIVE_ENABLED','PAYMONGO_OWNER_7_SECRET_KEY','PAYMONGO_OWNER_7_WEBHOOK_SECRET','PAYMONGO_OWNER_8_SECRET_KEY','PAYMONGO_OWNER_8_WEBHOOK_SECRET'];
const oldEnv = Object.fromEntries(envNames.map(key => [key,process.env[key]]));
process.env.JWT_SECRET = 'gateway-test-jwt-secret';
let links;
let queries, room, attempt, record, apiCalls, paymentState, providerError, credits, creationResponse, claimBusy;
const query = async (sql, values = []) => {
  queries.push({ sql, values });
  if(sql.startsWith('SELECT * FROM owner_linked_payment_accounts'))return {rows:links[values[0]] && values[1]===false ? [links[values[0]]] : [],rowCount:links[values[0]] ? 1 : 0};
  const rows = rows => ({ rows, rowCount: rows.length });
  if (sql.startsWith('SELECT l.')) return rows(values[1] === 2 && room ? [room] : []);
  if (sql.startsWith('SELECT p.id,p.payment_status')) return rows(attempt && ['pending','paid'].includes(record.payment_status) && values[2] === attempt.livemode ? [{ id:record.id,payment_status:record.payment_status,payment_provider:'paymongo',attempt_id:attempt.id }] : []);
  if (sql.startsWith('INSERT INTO payments')) { record = { id:1,booking_id:11,payment_status:'pending',payment_provider:'paymongo',amount:values[1] }; return rows([record]); }
  if (sql.startsWith('INSERT INTO payment_gateway_attempts')) {
    attempt = { id:values[0],payment_id:values[1],owner_id:values[2],amount_minor:values[3],livemode:values[4],request_payload:values[5],credential_fingerprint:values[6],linked_account_id:values[7],parent_account_id:values[8],session_id:null,checkout_url:null,creation_started:false };
    return rows([{ ...attempt }]);
  }
  if (sql.startsWith('SELECT a.*')) {
    if (!attempt || attempt.id !== values[0] || (sql.includes('b.tenant_id=$2') && values[1] !== 2) || (sql.includes('a.owner_id=$2') && Number(values[1]) !== Number(attempt.owner_id))) return rows([]);
    if (sql.includes('bh.owner_id=$2') && Number(values[1]) !== Number(room.owner_id)) return rows([]);
    return rows([{ ...attempt,payment_status:record.payment_status,booking_id:record.booking_id }]);
  }
  if (sql.includes('creation_started=TRUE')) {
    if (claimBusy || attempt.creation_started) return rows([]);
    attempt.creation_started = true; return rows([{ id:attempt.id }]);
  }
  if (sql.startsWith('UPDATE payment_gateway_attempts SET session_id')) { attempt.session_id = values[1]; attempt.checkout_url = values[2]; return rows([attempt]); }
  if (sql.startsWith('UPDATE payment_gateway_attempts')) return rows([]);
  if (sql.startsWith('UPDATE payments SET payment_status')) {
    if (record.payment_status === 'pending') { record.payment_status = values[1]; if (values[1] === 'paid') credits++; }
    return rows([record]);
  }
  if (sql.startsWith('SELECT * FROM payments') || sql.startsWith('SELECT booking_id,payment_provider')) return rows(record ? [record] : []);
  return rows([]);
};
require.cache[require.resolve('../../src/shared/http-helpers')] = { id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,
  exports:{ db:{ query,connect:async () => ({ query,release() {} }) },isAdmin:user => user.role === 'admin',getBookingWithAccess:async () => ({ tenant_id:2,owner_id:7 }),canAccessBooking:() => true } };
const provider = require('../../src/features/payments/paymongo');
const vault = require('../../src/features/payments/credential-vault');
const originalApi = provider.api;
const session = (paid = false) => ({ id:'cs_test123',type:'checkout_session',attributes:{ livemode:attempt.livemode,reference_number:attempt.id,metadata:{PYM_executed_for:attempt.linked_account_id,PYM_requested_by:attempt.parent_account_id},
  line_items:[{ amount:150000,currency:'PHP',quantity:1 }],checkout_url:'https://checkout.paymongo.com/cs_test123',status:paymentState === 'expired' ? 'expired' : 'active',
  payments:paid ? [{ id:'pay_test123',attributes:{ amount:150000,currency:'PHP',status:'paid',source:{ type:'gcash' } } }] : [] } });
let server, origin;
before(async () => {
  const app = express();
  app.post('/webhooks/linked/:ownerId/:mode',express.raw({type:'application/json'}),require('../../src/features/payments/gateway.routes.js').linkedWebhook);
  app.post('/webhooks/:ownerId',express.raw({ type:'application/json' }),require('../../src/features/payments/gateway.routes.js').webhook);
  app.use(express.json()); app.use('/payments',require('../../src/features/payments/payments.routes.js'));
  server = await new Promise(resolve => { const listening = app.listen(0,'127.0.0.1',() => resolve(listening)); }); origin = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  Object.assign(process.env,{ PUBLIC_APP_URL:'http://localhost:4200',PUBLIC_API_URL:'http://localhost:5000',PAYMONGO_LIVE_ENABLED:'false',PAYMONGO_OWNER_7_SECRET_KEY:'sk_test_ownerSeven',PAYMONGO_OWNER_7_WEBHOOK_SECRET:'test-webhook-seven',PAYMONGO_OWNER_8_SECRET_KEY:'sk_test_ownerEight',PAYMONGO_OWNER_8_WEBHOOK_SECRET:'test-webhook-eight' });
  Object.assign(process.env,{PAYMONGO_PLATFORM_SECRET_KEY:'sk_test_platformSecret',PAYMONGO_PLATFORM_ACCOUNT_ID:'org_platform123',PAYMONGO_PLATFORM_WEBHOOK_SECRET:'platform-webhook',PAYMENT_CREDENTIAL_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64')});
  links={};
  for(const [id,secret] of [[7,'test-webhook-seven'],[8,'test-webhook-eight']])links[id]={owner_id:id,livemode:false,parent_account_id:'org_platform123',linked_account_id:'org_owner'+id+'123',active:true,invitation_status:'accepted',activation_status:'activated',gcash_enabled:true,encrypted_webhook_secret:vault.seal(id,{webhookSecret:secret,parentAccountId:'org_platform123',linkedAccountId:'org_owner'+id+'123',live:false})};
  queries = []; attempt = null; record = null; apiCalls = []; credits = 0; providerError = null; creationResponse = null; paymentState = 'pending'; claimBusy = false;
  room = { owner_id:7,monthly_rate:'1500.00',name:'Cozy House',room_number:'101',start_month:'2026-10',end_month:'2027-01' };
  provider.api = async (config,path,payload,key) => { apiCalls.push({ owner:config.ownerId,linkedAccountId:config.linkedAccountId,secretKey:config.secretKey,path,payload,key }); if (providerError) throw providerError; return path.startsWith('/v2') ? creationResponse || session() : session(paymentState === 'paid'); };
});
after(async () => { provider.api = originalApi; await new Promise(resolve => server.close(resolve)); for (const key of envNames) oldEnv[key] === undefined ? delete process.env[key] : process.env[key] = oldEnv[key]; });
const request = (path,method = 'GET',body,sub = 2,role = 'tenant') => fetch(`${origin}/payments${path}`,{ method,headers:{ 'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({ sub,role },process.env.JWT_SECRET)}` },body:body ? JSON.stringify(body) : undefined });
const checkout = (body = {},sub = 2,role = 'tenant') => request('/gateway/checkout','POST',{ bookingId:11,rentMonth:'2026-10',approvalConfirmed:true,...body },sub,role);
const delivery = (owner = 7,alter = {},legacy = false) => {
  const event = { type:'checkout_session.payment.paid',livemode:false,data:session(true),...alter };
  const body = JSON.stringify({ data:legacy ? { attributes:event } : event });
  const t = String(Math.floor(Date.now()/1000));
  const te = crypto.createHmac('sha256',process.env[`PAYMONGO_OWNER_${owner}_WEBHOOK_SECRET`]).update(`${t}.${body}`).digest('hex');
  return fetch(`${origin}/webhooks/linked/${owner}/test`,{ method:'POST',headers:{ 'Content-Type':'application/json','Paymongo-Signature':`t=${t},te=${te},li=` },body });
};

test('fails closed without owner credentials or with live keys not explicitly enabled', () => {
  assert.equal(provider.ownerConfig(99),null); assert.equal(provider.ownerConfig('7x'),null);
  process.env.PAYMONGO_OWNER_7_SECRET_KEY = 'sk_live_realKey'; assert.equal(provider.ownerConfig(7),null);
  process.env.PAYMONGO_LIVE_ENABLED = 'true'; assert.equal(provider.ownerConfig(7),null);
  process.env.PUBLIC_APP_URL = 'https://app.example'; process.env.PUBLIC_API_URL = 'https://api.example'; assert.equal(provider.ownerConfig(7).live,true);
});
test('does not fallback to another merchant or leak configuration through unconfigured checkout', async () => {
  delete process.env.PAYMONGO_PLATFORM_SECRET_KEY; assert.equal((await checkout()).status,400); assert.equal(apiCalls.length,0); assert.equal(attempt,null);
});
test('only the booking tenant with an active lease can start checkout', async () => {
  assert.equal((await checkout({},99)).status,400); assert.equal((await checkout({},7,'owner')).status,403); room = null; assert.equal((await checkout()).status,400); assert.equal(apiCalls.length,0);
});
test('requires explicit tenant approval before reserving or creating monthly checkout', async () => { assert.equal((await checkout({ approvalConfirmed:false })).status,400); assert.equal((await checkout({ approvalConfirmed:'true' })).status,400); assert.equal(apiCalls.length,0); assert.equal(attempt,null); });
test('rejects invalid booking/month and months outside the lease', async () => {
  for (const body of [{ bookingId:'11x' },{ rentMonth:'2026-13' },{ rentMonth:'0000-01' },{ rentMonth:'2026-09' },{ rentMonth:'2027-02' }]) assert.equal((await checkout(body)).status,400);
  assert.equal(apiCalls.length,0);
});
test('uses server rent, configured owner and GCash only, never client fee, payee, return URL or paid status', async () => {
  const response = await checkout({ amount:1,ownerId:8,returnUrl:'https://evil.example',paymentStatus:'paid' }); assert.equal(response.status,200);
  const result = await response.json(); assert.equal(result.paymentStatus,'pending'); assert.equal(result.testMode,true); assert.equal(record.amount,'1500.00');
  const call = apiCalls[0]; assert.equal(call.owner,7); assert.equal(call.linkedAccountId,'org_owner7123'); assert.equal(call.secretKey,'sk_test_platformSecret'); assert.equal(call.key,attempt.id); assert.equal(call.payload.data.attributes.line_items[0].amount,150000);
  assert.deepEqual(call.payload.data.attributes.payment_method_types,['gcash']); assert.match(call.payload.data.attributes.success_url,/^http:\/\/localhost:4200\/dashboard\?tab=payments&checkout=/);
  assert.equal(call.payload.data.attributes.pass_on_fees,false); assert.equal(credits,0);
  assert(!JSON.stringify(result).includes('sk_test')); assert.equal(attempt.credential_fingerprint,provider.childConfig(provider.platformConfig(),'org_owner7123',7).fingerprint);
});
test('reuses a pending checkout instead of creating another charge for the same rent month', async () => {
  await checkout(); const result = await (await checkout()).json(); assert.equal(result.checkoutUrl,attempt.checkout_url); assert.equal(apiCalls.filter(call => call.path.startsWith('/v2')).length,1);
});
test('blocks already paid months and manual submissions already pending', async () => {
  await checkout(); record.payment_status = 'paid'; assert.equal((await checkout()).status,409);
});
test('holds uncertain timeouts and never creates a second session even after retry', async () => {
  providerError = new Error('timeout'); assert.equal((await checkout()).status,502); assert.equal(record.payment_status,'pending'); assert.equal(attempt.creation_started,true);
  providerError = null; assert.equal((await checkout()).status,409); assert.equal(apiCalls.length,1);
});
test('does not submit a concurrent create when another request claimed the attempt', async () => {
  claimBusy = true; assert.equal((await checkout()).status,409); assert.equal(apiCalls.length,0);
});
test('does not move a held attempt to a different merchant, different API key or changed monthly fee', async () => {
  await checkout(); process.env.PAYMONGO_PLATFORM_SECRET_KEY = 'sk_test_changedKey'; assert.equal((await checkout()).status,409); assert.equal(apiCalls.length,1);
  process.env.PAYMONGO_PLATFORM_SECRET_KEY = 'sk_test_platformSecret'; room.monthly_rate = '2500'; assert.equal((await checkout()).status,409);
});
test('gateway status is tenant-scoped and does not trust success query strings', async () => {
  await checkout(); assert.equal((await request(`/gateway/${attempt.id}?success=true`)).status,200); assert.equal(record.payment_status,'pending');
  assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,99)).status,404); assert.equal((await request('/gateway/not-an-id')).status,400);
});
test('provider-verified paid checkout automatically updates records once, including repeated delivery', async () => {
  await checkout(); paymentState = 'paid'; assert.equal((await delivery()).status,200); assert.equal(record.payment_status,'paid'); assert.equal(credits,1);
  assert.equal((await delivery()).status,200); assert.equal(credits,1); assert.match(queries.find(q => q.sql.startsWith('UPDATE payments SET payment_status')).sql,/AND payment_status='pending'/);
});
test('accepts the legacy attributes event envelope using the same signature verification', async () => { await checkout(); paymentState = 'paid'; assert.equal((await delivery(7,{},true)).status,200); assert.equal(credits,1); });
test('status checks recover a delayed webhook through the owner API', async () => { await checkout(); paymentState = 'paid'; const result = await (await request(`/gateway/${attempt.id}`)).json(); assert.equal(result.paymentStatus,'paid'); assert.equal(credits,1); });
test('the receiving owner can confirm only provider-verified receipt without creating another charge', async () => {
  await checkout(); const pending = await (await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).json(); assert.equal(pending.paymentStatus,'pending'); assert.equal(pending.checkoutUrl,null); assert.equal(credits,0);
  const scoped = queries.find(q => q.sql.includes('bh.owner_id=$2')); assert.match(scoped.sql,/a.owner_id=\$2 AND bh.owner_id=\$2/); assert.deepEqual(scoped.values,[attempt.id,7]);
  paymentState = 'paid'; const paid = await (await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).json(); assert.equal(paid.paymentStatus,'paid'); assert.equal(paid.checkoutUrl,null); assert.equal(credits,1);
  assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).status,200); assert.equal(credits,1); assert.equal(apiCalls.filter(call => call.path.startsWith('/v2')).length,1);
});
test('owners cannot confirm another merchant or payments for a property transferred away from them', async () => {
  await checkout(); const beforeCalls = apiCalls.length; assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,8,'owner')).status,404);
  room.owner_id = 8; assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).status,404); assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,8,'owner')).status,404);
  assert.equal(apiCalls.length,beforeCalls); assert.equal(credits,0);
});
test('admin and guest roles cannot use the owner confirmation endpoint', async () => { await checkout(); for (const role of ['admin','guest']) assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,7,role)).status,403); assert.equal(credits,0); });
test('owner checks fail closed when the provider is unavailable or merchant credentials changed', async () => {
  await checkout(); providerError = new Error('Provider unavailable'); assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).status,502); assert.equal(record.payment_status,'pending'); assert.equal(credits,0);
  providerError = null; process.env.PAYMONGO_PLATFORM_SECRET_KEY = 'sk_test_changedKey'; assert.equal((await request(`/gateway/${attempt.id}`,'GET',undefined,7,'owner')).status,503); assert.equal(credits,0);
});
test('requests webhook retry if the provider API has not confirmed a paid event yet', async () => {
  await checkout(); assert.equal((await delivery()).status,503); assert.equal(credits,0);
  paymentState = 'paid'; assert.equal((await delivery()).status,200); assert.equal(credits,1);
});
test('recovers a lost creation response when a valid paid webhook supplies the session id', async () => {
  providerError = new Error('timeout'); await checkout(); assert.equal(attempt.session_id,null); providerError = null; paymentState = 'paid'; assert.equal((await delivery()).status,200); assert.equal(attempt.session_id,'cs_test123'); assert.equal(credits,1);
});
test('only provider-confirmed expiration marks the checkout failed; failed payment attempts leave it pending', async () => {
  await checkout(); const result = await (await request(`/gateway/${attempt.id}`)).json(); assert.equal(result.paymentStatus,'pending'); paymentState = 'expired';
  assert.equal((await (await request(`/gateway/${attempt.id}`)).json()).paymentStatus,'failed'); assert.equal(credits,0);
});
test('invalid signatures and unsigned callbacks cannot affect a payment', async () => {
  await checkout(); const response = await fetch(`${origin}/webhooks/linked/7/test`,{ method:'POST',headers:{ 'Content-Type':'application/json','Paymongo-Signature':'t=0,te=bad' },body:'{}' });
  assert.equal(response.status,401); assert.equal(apiCalls.length,1); assert.equal(credits,0);
});
test('another merchant and wrong-mode webhook cannot confirm the rent', async () => {
  await checkout(); assert.equal((await delivery(8)).status,404); assert.equal((await delivery(7,{ livemode:true })).status,400); assert.equal(credits,0);
});
test('amount, currency, payment method, session and reference mismatches fail closed', () => {
  const value = { id:'00000000-0000-4000-8000-000000000001',amount_minor:150000,livemode:false,session_id:'cs_test123' };
  attempt = value;
  for (const modify of [s => s.attributes.payments[0].attributes.amount=1,s => s.attributes.payments[0].attributes.currency='USD',s => s.attributes.payments[0].attributes.source.type='card',s => s.id='cs_other',s => s.attributes.reference_number='other',s => s.attributes.livemode=true,s => s.attributes.line_items[0].quantity=2]) {
    const data = session(true); modify(data); assert.throws(() => provider.validateSession(data,value));
  }
});
test('signature uses exact bytes, correct mode, fresh timestamp, and rejects duplicate header fields', () => {
  const config = provider.ownerConfig(7),body = Buffer.from('{"amount":1}'),t = String(Math.floor(Date.now()/1000));
  const te = crypto.createHmac('sha256',config.webhookSecret).update(`${t}.`).update(body).digest('hex');
  assert.equal(provider.verifySignature(body,`t=${t},te=${te},li=`,config),true);
  assert.equal(provider.verifySignature(Buffer.from('{"amount": 1}'),`t=${t},te=${te},li=`,config),false);
  assert.equal(provider.verifySignature(body,`t=${t},te=${te}`,config,Date.now()+301000),false);
  assert.equal(provider.verifySignature(body,`t=${t},te=${te},te=${te}`,config),false);
  assert.equal(provider.verifySignature(body,`t=${t},li=${te}`,config),false);
});
test('manual review and deletion of gateway payments are blocked even for owner/admin', async () => {
  await checkout(); assert.equal((await request('/1','PUT',{ paymentStatus:'paid' },7,'owner')).status,409);
  assert.equal((await request('/1','DELETE',undefined,7,'owner')).status,409); assert.equal(credits,0);
});
test('only an allowlisted provider checkout URL is eligible for browser redirect', () => {
  assert.equal(provider.safeCheckoutUrl('https://checkout.paymongo.com/cs_123#secret'),true);
  for (const url of ['javascript:alert(1)','https://evil.example','https://checkout.paymongo.com.evil.example','https://user:pass@checkout.paymongo.com/path','http://checkout.paymongo.com/path','https://checkout.paymongo.com:444/path']) assert.equal(provider.safeCheckoutUrl(url),false);
});
test('a linked recipient change cannot move an existing rent attempt to another wallet',async()=>{
  await checkout();const original=attempt.linked_account_id;
  links[7].linked_account_id='org_replaced123';links[7].encrypted_webhook_secret=vault.seal(7,{webhookSecret:'replacement-test',parentAccountId:'org_platform123',linkedAccountId:'org_replaced123',live:false});
  assert.equal((await checkout()).status,409);assert.equal(attempt.linked_account_id,original);assert.equal(apiCalls.filter(call=>call.path==='/v2/checkout_sessions').length,1);
  assert.equal((await request(`/gateway/${attempt.id}`)).status,503);assert.equal(credits,0);
});
test('provider-added account metadata is required and must match the pinned payment recipient',async()=>{
  await checkout();const original=provider.api;
  try{
    for(const metadata of [{},{PYM_executed_for:'org_wrong123',PYM_requested_by:'org_platform123'},{PYM_executed_for:'org_owner7123',PYM_requested_by:'org_wrong123'}]){
      provider.api=async()=>{const value=session(true);value.attributes.metadata=metadata;return value;};
      assert.equal((await delivery()).status,503);assert.equal(credits,0);
    }
  }finally{provider.api=original;}
});
test('historical attempts reconcile with their original owner credentials without changing the payee',async()=>{
  await checkout();attempt.linked_account_id=null;attempt.parent_account_id=null;attempt.credential_fingerprint=provider.ownerConfig(7).fingerprint;paymentState='paid';
  const response=await request(`/gateway/${attempt.id}`);assert.equal(response.status,200);assert.equal((await response.json()).paymentStatus,'paid');assert.equal(credits,1);
  const call=apiCalls.at(-1);assert.equal(call.secretKey,'sk_test_ownerSeven');assert.equal(call.linkedAccountId,undefined);
});

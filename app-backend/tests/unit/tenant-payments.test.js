const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'tenant-gcash-test-secret';
let queries, context, record, released, duplicate, failedWrite;
const baseContext = { monthly_rate: '1500.00', start_month: '2026-10', end_month: null, gcash_account_name: 'Owner Test Account', gcash_number: '09171234567',bank_name:'Test Bank',bank_account_name:'Test Owner',bank_account_number:'001234567890',cash_enabled:true,preferred_payment_method:'gcash' };
const baseRecord = { id: 1, booking_id: 11, submitted_by_role: 'tenant', rent_month: '2026-10', payment_status: 'pending', reference_number: '1234567890123', proof_image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC' };
const body = { bookingId: 11, amount: 1500, paymentFor: 'rent', paymentMethod: 'gcash', rentMonth: '2026-10', referenceNumber: '123 456 7890123', proofImage: baseRecord.proof_image, gcashAccountName: baseContext.gcash_account_name, gcashNumber: baseContext.gcash_number };
const query = async (sql, values) => {
  queries.push({ sql, values });
  if(sql.startsWith('SELECT p.payment_for'))return {rows:context?[{...context,payment_for:'rent',submitted_by_role:'tenant',payment_method:queries.find(q=>q.sql.startsWith('INSERT')).values[7]}]:[],rowCount:context?1:0};
  if (sql.includes('FOR UPDATE')) return { rows: values[1] === 2 && context ? [context] : [], rowCount: 1 };
  if (sql.startsWith('INSERT')) {
    if (duplicate) throw Object.assign(new Error('Duplicate payment'), { code: '23505' });
    if (failedWrite) throw new Error('Write failed');
    return { rows: [{ ...baseRecord, gcash_account_name: values[5], gcash_number: values[6] }], rowCount: 1 };
  }
  if (sql.startsWith('UPDATE boarding_houses')) return { rows: values[8] === 99 ? [] : [{ id: 1, name: 'House', gcash_account_name: values[0], gcash_number: values[1] }], rowCount: values[8] === 99 ? 0 : 1 };
  if (sql.startsWith('UPDATE payments')) return { rows: [{ ...record, payment_status: values[0], review_note: values[1] }], rowCount: 1 };
  if (sql.startsWith('SELECT * FROM payments')) return { rows: record ? [record] : [], rowCount: record ? 1 : 0 };
  if (sql.startsWith('SELECT p.')) return { rows: values?.[1] === 99 ? [] : [record], rowCount: values?.[1] === 99 ? 0 : 1 };
  if (sql.startsWith('SELECT')) return { rows: [baseContext], rowCount: 1 };
  return { rows: [], rowCount: 1 };
};
require.cache[require.resolve('../../src/shared/http-helpers')] = { id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
  exports: { db: { query, connect: async () => ({ query, release: () => released++ }) }, idParam: Number, isAdmin: user => user.role === 'admin',
    getBookingWithAccess: async () => ({ tenant_id: 2, owner_id: '7' }), canAccessBooking: user => user.role === 'admin' || [2, 7].includes(Number(user.sub)) },
};
const proofPath=require.resolve('../../src/features/auth/security-proofs');
require(proofPath);require.cache[proofPath].exports={...require(proofPath),grant:async(_client,req)=>({id:req.user.sub,email:'owner@example.test'})};
let server, url;
before(async () => { const app = express(); app.use(express.json({ limit: '10mb' })); app.use('/payments', require('../../src/features/payments/payments.routes.js')); server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); url = `http://127.0.0.1:${server.address().port}/payments`; });
beforeEach(() => { queries = []; context = { ...baseContext }; record = { ...baseRecord }; released = 0; duplicate = failedWrite = false; });

test('SQL binding: owner payment review uses a bound note and owner scope', async () => {
  const statements = [];
  for (const reviewNote of ["Owner's account shows no receipt", 'Please check the bank reference.']) {
    queries = [];
    record = { ...baseRecord };
    const response = await request('/1', 'PUT', { paymentStatus: 'failed', reviewNote }, 'owner', 7);
    assert.equal(response.status, 200);
    const update = queries.find(q => q.sql.startsWith('UPDATE payments'));
    assert.match(update.sql, /review_note=\$2\b/);
    assert.match(update.sql, /bh\.owner_id=\$4\b/);
    assert.deepEqual(update.values.slice(0, 4), ['failed', reviewNote, 1, 7]);
    assert.ok(queries.every(q => !q.sql.includes(reviewNote)));
    statements.push(update.sql);
  }
  assert.equal(statements[0], statements[1]);
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
const request = (suffix = '', method = 'GET', payload, role = 'tenant', sub = 2) => fetch(url + suffix, { method, headers: { 'Content-Type': 'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1', Authorization: `Bearer ${jwt.sign({ role, sub }, process.env.JWT_SECRET)}` }, body: payload ? JSON.stringify(payload) : undefined });

test('shows only accepted active leased rooms owned by the authenticated tenant', async () => { assert.equal((await request('/options')).status, 200); assert.match(queries[0].sql, /b.tenant_id=\$1/); assert.match(queries[0].sql, /l.status='active'/); assert.match(queries[0].sql, /'confirmed','checked_in'/); assert.deepEqual(queries[0].values, [2]); });
test('stores GCash proof as pending, never trusts a paid status, fee, payee or submitter from the tenant body', async () => {
  const response = await request('', 'POST', { ...body, paymentStatus: 'paid', submitted_by_role: 'owner', gcash_number: '09999999999' });
  assert.equal(response.status, 201); const result = await response.json(); assert.equal(result.payment_status, 'pending'); assert.equal(result.gcash_number, baseContext.gcash_number);
  const insert = queries.find(q => q.sql.startsWith('INSERT')); assert.match(insert.sql, /'pending',NULL,'tenant'/); assert.deepEqual(insert.values, [11, '1500.00', '1234567890123', '2026-10-01', body.proofImage, baseContext.gcash_account_name, baseContext.gcash_number, 'gcash']); assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released, 1);
});
test('another tenant cannot submit a payment for this room', async () => { assert.equal((await request('', 'POST', body, 'tenant', 99)).status, 400); assert(!queries.some(q => q.sql.startsWith('INSERT'))); assert.equal(queries.at(-1).sql, 'ROLLBACK'); });
for (const [name, payload] of [['nonpositive', { amount: -10 }], ['nonfinite', { amount: 'Infinity' }], ['fractional cents', { amount: '1500.001' }], ['invalid booking', { bookingId: '1abc' }], ['missing receipt', { proofImage: '' }], ['SVG receipt', { proofImage: 'data:image/svg+xml;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC' }], ['invalid base64', { proofImage: 'data:image/png;base64,A' }], ['invalid month', { rentMonth: '2026-13' }], ['unsupported method', { paymentMethod: 'crypto' }], ['other purpose', { paymentFor: 'utility' }]]) {
  test(`rejects ${name} submissions before creating payments`, async () => { assert.equal((await request('', 'POST', { ...body, ...payload })).status, 400); assert(!queries.some(q => q.sql.startsWith('INSERT'))); });
}
test('rejects receipt images over 5 MB', async () => { assert.equal((await request('', 'POST', { ...body, proofImage: `data:image/png;base64,${Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')}` })).status, 400); });
test('rejects underpaying the lease monthly fee', async () => { assert.equal((await request('', 'POST', { ...body, amount: 100 })).status, 400); assert(!queries.some(q => q.sql.startsWith('INSERT'))); });
test('uses owner receiving details rather than trusting the tenant body', async()=>{ const response=await request('', 'POST',{...body,gcashNumber:'09999999999'});assert.equal(response.status,201);const insert=queries.find(q=>q.sql.startsWith('INSERT'));assert.equal(insert.values[6],baseContext.gcash_number); });
test('requires an active lease and allows configured cash without GCash',async()=>{context=null;assert.equal((await request('','POST',body)).status,400);context={...baseContext,gcash_number:null,gcash_account_name:null};assert.equal((await request('','POST',{...body,paymentMethod:'cash'})).status,201);});
test('bounds the rent month to the lease dates', async () => { context.end_month = '2026-11'; for (const rentMonth of ['2026-09','2026-12']) assert.equal((await request('', 'POST', { ...body, rentMonth })).status, 400); assert(!queries.some(q => q.sql.startsWith('INSERT'))); });
test('returns conflict and rolls back duplicate rent months or GCash references', async () => { duplicate = true; const response = await request('', 'POST', body); assert.equal(response.status, 409); assert.equal(queries.at(-1).sql, 'ROLLBACK'); assert.equal(released, 1); });
test('rolls back an unexpected write failure', async () => { failedWrite = true; assert.equal((await request('', 'POST', body)).status, 500); assert.equal(queries.at(-1).sql, 'ROLLBACK'); });
test('lists omit large proof data; detail requests are owner/tenant scoped and include it', async () => { await request(); assert(!queries[0].sql.includes('p.proof_image')); assert.match(queries[0].sql, /WHERE b.tenant_id=\$1/); queries = []; const response = await request('/1'); assert.equal(response.status, 200); assert.equal((await response.json()).proof_image, body.proofImage); assert.match(queries[0].sql, /AND b.tenant_id=\$2/); assert.equal((await request('/1', 'GET', undefined, 'tenant', 99)).status, 404); });
test('owners see only their property payment records', async () => { await request('', 'GET', undefined, 'owner', 7); assert.match(queries[0].sql, /WHERE bh.owner_id=\$1/); });
test('owners configure only their properties and normalize +63 numbers', async () => { const response = await request('/settings/1', 'PUT', { accountName: ' Owner Account ', accountNumber: '+63 917 123 4567' }, 'owner', 7); assert.equal(response.status, 200); assert.equal((await response.json()).gcash_number, '09171234567'); assert.deepEqual(queries.find(q=>q.sql.startsWith('UPDATE boarding_houses')).values, ['Owner Account','09171234567',null,null,null,'gcash',true,1,7]); assert.match(queries.find(q=>q.sql.startsWith('UPDATE boarding_houses')).sql, /AND owner_id=\$9/); assert.equal((await request('/settings/1', 'PUT', { accountName: 'Owner', accountNumber: '09171234567' }, 'owner', 99)).status, 404); });
test('tenants cannot change receiving accounts or review payments', async () => { assert.equal((await request('/settings/1', 'PUT', { accountName: 'Tenant', accountNumber: '09171234567' })).status, 403); assert.equal((await request('/1', 'PUT', { paymentStatus: 'paid' })).status, 403); assert.equal(queries.length, 0); });
test('rejects invalid account names and numbers', async () => { assert.equal((await request('/settings/1', 'PUT', { accountName: '', accountNumber: '123' }, 'owner', 7)).status, 400); assert.equal(queries.length, 0); });
test('the actual owner can atomically verify pending payments without changing the submitted reference', async () => { const response = await request('/1', 'PUT', { paymentStatus: 'paid',receiptConfirmed:true, referenceNumber: 'SPOOFED' }, 'owner', 7); assert.equal(response.status, 200); const update = queries.find(q => q.sql.startsWith('UPDATE')); assert.match(update.sql, /p.payment_status='pending'/); assert.match(update.sql, /reviewed_at=CURRENT_TIMESTAMP/); assert.match(update.sql, /paid_at=CASE WHEN \$1::varchar='paid' THEN CURRENT_TIMESTAMP/); assert.match(update.sql, /bh.owner_id=\$4/); assert.deepEqual(update.values, ['paid',null,1,7,null,7]); });
test('owner confirmation requires explicit acknowledgment of actual receipt', async () => { for (const receiptConfirmed of [undefined,false,'true']) assert.equal((await request('/1','PUT',{ paymentStatus:'paid',receiptConfirmed },'owner',7)).status,400); assert(!queries.some(q => q.sql.startsWith('UPDATE'))); });
test('another owner cannot review tenant payments', async () => { assert.equal((await request('/1', 'PUT', { paymentStatus: 'paid' }, 'owner', 99)).status, 403); assert(!queries.some(q => q.sql.startsWith('UPDATE'))); });
test('declines require a tenant-visible reason', async () => { assert.equal((await request('/1', 'PUT', { paymentStatus: 'failed' }, 'owner', 7)).status, 400); assert.equal((await request('/1', 'PUT', { paymentStatus: 'failed', reviewNote: 'Reference not found in my GCash history.' }, 'owner', 7)).status, 200); });
test('already reviewed submissions cannot be verified twice or reset to pending', async () => { record.payment_status = 'paid'; assert.equal((await request('/1', 'PUT', { paymentStatus: 'paid' }, 'owner', 7)).status, 409); record.payment_status = 'pending'; assert.equal((await request('/1', 'PUT', { paymentStatus: 'pending' }, 'owner', 7)).status, 409); });
test('guests cannot submit payments and unauthenticated users cannot get private options', async () => { assert.equal((await request('', 'POST', body, 'guest', 2)).status, 403); assert.equal((await fetch(url + '/options')).status, 401); });

for (const method of ['gcash','bank_transfer','cash']) test('accepts a receipt without a reference for '+method,async()=>{const response=await request('','POST',{...body,paymentMethod:method,referenceNumber:''});assert.equal(response.status,201);const insert=queries.find(q=>q.sql.startsWith('INSERT'));assert.equal(insert.values[2],null);assert.equal(insert.values[7],method);});
test('rejects spoofed raster contents',async()=>{assert.equal((await request('','POST',{...body,proofImage:'data:image/png;base64,aGVsbG8='})).status,400);assert(!queries.some(q=>q.sql.startsWith('INSERT')));});
test('owner cannot review a submission without a receipt',async()=>{record.proof_image=null;assert.equal((await request('/1','PUT',{paymentStatus:'paid',receiptConfirmed:true},'owner',7)).status,409);assert(!queries.some(q=>q.sql.startsWith('UPDATE')));});

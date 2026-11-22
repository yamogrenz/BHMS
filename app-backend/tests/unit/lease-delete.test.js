const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express'), jwt = require('jsonwebtoken');
const previous = process.env.JWT_SECRET; process.env.JWT_SECRET = 'lease-delete-tests';
const confirmation = { confirmDeletion:true, recordKind:'mistake', reason:'Duplicate test agreement', retentionReviewReference:'REVIEW-123', noContractOrDispute:true };
let queries, lease, failure, protectedRecord, released, removedCount;
const query = async (sql,values) => {
  queries.push({sql,values});
  if(sql.includes('FOR UPDATE')) return {rows:lease?[lease]:[]};
  if(sql.includes(' AS protected')) return {rows:[{protected:protectedRecord}]};
  if(sql.startsWith('INSERT INTO lease_lifecycle_events')&&failure==='audit') throw Error('Private audit failure');
  if(sql.startsWith('DELETE FROM leases')) {
    if(failure==='delete')throw Error('Private database failure');
    if(failure==='linked')throw Object.assign(Error('FK conflict'),{code:'23503'});
    return {rows:[],rowCount:removedCount};
  }
  if(sql==='COMMIT'&&failure==='commit')throw Error('Commit failed');
  return {rows:[],rowCount:0};
};
let server,url;
before(async()=>{const app=express();app.use(express.json());app.use('/leases',require('../../src/features/leases/lease-lifecycle')({connect:async()=>({query,release:()=>released++})}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}/leases`;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(previous===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previous;});
beforeEach(()=>{
  queries=[];protectedRecord=false;failure='';released=0;removedCount=1;
  lease={id:1,public_reference:'LSE-TEST',booking_id:11,property_owner_id:7,status:'ended',booking_status:'completed',monthly_rate:0,booking_rate:0,deposit_amount:0,reservation_fee_cents:0,reservation_credit_cents:0,reservation_state:'not_required',reservation_terms_accepted_at:null};
});
const remove=(body=confirmation,role='admin',id='1')=>fetch(`${url}/${id}`,{method:'DELETE',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({role,sub:99},process.env.JWT_SECRET)}`},body:JSON.stringify(body)});
test('administrator deletes only a zero-value mistake/test and records the review atomically',async()=>{
  assert.equal((await remove()).status,200);assert.match(queries[1].sql,/FOR UPDATE OF r,b,l,bh/);assert.deepEqual(queries[1].values,[1]);
  const audit=queries.find(item=>item.sql.startsWith('INSERT INTO lease_lifecycle_events'));
  assert.deepEqual(audit.values,[1,'LSE-TEST',11,7,99,'deleted','mistake: Duplicate test agreement','REVIEW-123']);
  assert(queries.indexOf(audit)<queries.findIndex(item=>item.sql.startsWith('DELETE FROM leases')));
  assert(!queries.some(item=>/^(DELETE FROM bookings|UPDATE |DELETE FROM payments)/.test(item.sql)));assert.equal(queries.at(-1).sql,'COMMIT');assert.equal(released,1);
});
for(const role of ['owner','tenant','guest'])test(`${role} cannot permanently delete leases`,async()=>{assert.equal((await remove(undefined,role)).status,403);assert.equal(queries.length,0);});
for(const body of [{},{...confirmation,confirmDeletion:false},{...confirmation,recordKind:'normal'},{...confirmation,retentionReviewReference:''},{...confirmation,noContractOrDispute:false},{...confirmation,reason:'no'}])test(`requires explicit administrator review ${JSON.stringify(body)}`,async()=>{assert.equal((await remove(body)).status,400);assert.equal(queries.length,0);});
for(const id of ['0','-1','1junk','9007199254740993'])test(`rejects invalid id ${id}`,async()=>{assert.equal((await remove(undefined,'admin',id)).status,400);assert.equal(queries.length,0);});
for(const field of ['monthly_rate','booking_rate','deposit_amount','reservation_fee_cents','reservation_credit_cents'])test(`protects ${field} obligations, even on ended leases`,async()=>{lease[field]=10;assert.equal((await remove()).status,409);assert(!queries.some(item=>item.sql.startsWith('DELETE')));});
for(const status of ['active','cancelled','terminated'])test(`protects ${status} records`,async()=>{lease.status=status;assert.equal((await remove()).status,409);});
for(const state of ['refund_required','refunded','refund_review','paid','under_review'])test(`protects ${state} reservations`,async()=>{lease.reservation_state=state;assert.equal((await remove()).status,409);});
test('accepted reservation terms cannot be deleted',async()=>{lease.reservation_terms_accepted_at=new Date();assert.equal((await remove()).status,409);});
test('completed booking is required',async()=>{lease.booking_status='confirmed';assert.equal((await remove()).status,409);});
test('payments, utilities, reservation history and support cases block deletion',async()=>{protectedRecord=true;assert.equal((await remove()).status,409);const guard=queries.find(item=>item.sql.includes(' AS protected'));for(const table of ['payments','room_utility_charges','support_tickets','reservation_audit_events'])assert(guard.sql.includes(table));assert(!queries.some(item=>item.sql.startsWith('DELETE')));});
test('unknown financial data fails closed',async()=>{delete lease.deposit_amount;assert.equal((await remove()).status,409);});
test('unknown protection result fails closed',async()=>{protectedRecord=undefined;assert.equal((await remove()).status,409);});
test('missing lease returns 404',async()=>{lease=null;assert.equal((await remove()).status,404);});
for(const kind of ['delete','audit','commit','row-count','linked'])test(`rolls back on ${kind} failure`,async()=>{failure=kind;if(kind==='row-count')removedCount=0;const response=await remove();assert.equal(response.status,kind==='linked'?409:500);assert(!(await response.json()).deletedId);assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(released,1);});

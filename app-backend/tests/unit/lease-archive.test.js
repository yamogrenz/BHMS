const assert=require('node:assert/strict');
const {test,before,after,beforeEach}=require('node:test');
const express=require('express'),jwt=require('jsonwebtoken');
const previous=process.env.JWT_SECRET;process.env.JWT_SECRET='lease-archive-tests';
let lease,queries,state,changed,failure,released;
const stamp='2026-11-22T01:00:00.000Z';
const query=async(sql,values)=>{
  queries.push({sql,values});
  if(sql.includes('FOR UPDATE'))return{rows:lease?[lease]:[]};
  if(sql.startsWith('INSERT INTO owner_lease_archives')){if(changed)state=stamp;return{rowCount:changed?1:0};}
  if(sql.startsWith('DELETE FROM owner_lease_archives')){if(changed)state=null;return{rowCount:changed?1:0};}
  if(sql.startsWith('SELECT archived_at'))return{rows:state?[{archived_at:state}]:[]};
  if(sql.startsWith('INSERT INTO lease_lifecycle_events')&&failure==='audit')throw Error('Private failure');
  if(sql==='COMMIT'&&failure==='commit')throw Error('Private failure');
  return{rows:[],rowCount:0};
};
let server,url;
before(async()=>{const app=express();app.use(express.json());app.use('/leases',require('../../src/features/leases/lease-lifecycle')({connect:async()=>({query,release:()=>released++})}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}/leases`;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(previous===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previous;});
beforeEach(()=>{lease={id:1,public_reference:'LSE-ONE',booking_id:11,property_owner_id:7,status:'ended',booking_status:'completed'};queries=[];state=null;changed=true;failure='';released=0;});
const request=(action='archive',body={confirmed:true},role='owner',id='1')=>fetch(`${url}/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({role,sub:7},process.env.JWT_SECRET)}`},body:JSON.stringify(body)});
test('archive is owner-scoped and writes only personal visibility and audit',async()=>{
  const response=await request();assert.equal(response.status,200);assert.equal((await response.json()).owner_archived_at,stamp);
  assert.match(queries[1].sql,/WHERE l.id=\$1 AND bh.owner_id=\$2 FOR UPDATE OF l,bh/);assert.deepEqual(queries[1].values,[1,7]);
  const writes=queries.filter(item=>/^(INSERT|UPDATE|DELETE)/.test(item.sql));assert.equal(writes.length,2);assert(writes.every(item=>/owner_lease_archives|lease_lifecycle_events/.test(item.sql)));
  assert.deepEqual(writes[1].values,[1,'LSE-ONE',11,7,7,'archived','',null]);assert.equal(queries.at(-1).sql,'COMMIT');assert.equal(released,1);
});
test('restore changes visibility without resuming tenancy or changing payments',async()=>{state=stamp;const response=await request('restore');assert.equal(response.status,200);assert.equal((await response.json()).owner_archived_at,null);assert.equal(lease.status,'ended');assert.equal(lease.booking_status,'completed');assert(!queries.some(item=>/^UPDATE/.test(item.sql)));assert.equal(queries.find(item=>item.sql.startsWith('INSERT INTO lease_lifecycle_events')).values[5],'restored');});
for(const action of ['archive','restore'])test(`${action} retries do not duplicate history`,async()=>{changed=false;state=action==='archive'?stamp:null;assert.equal((await request(action)).status,200);assert(!queries.some(item=>item.sql.startsWith('INSERT INTO lease_lifecycle_events')));});
for(const role of ['tenant','admin','guest'])test(`${role} cannot change owner visibility`,async()=>{assert.equal((await request('archive',undefined,role)).status,403);assert.equal(queries.length,0);});
for(const status of ['active','pending_verification','terminated','cancelled'])test(`${status} cannot be archived`,async()=>{lease.status=status;assert.equal((await request()).status,409);assert.equal(queries.at(-1).sql,'ROLLBACK');});
test('archive requires completed booking',async()=>{lease.booking_status='confirmed';assert.equal((await request()).status,409);});
test('missing or nonowned record does not write',async()=>{lease=null;assert.equal((await request()).status,404);assert(!queries.some(item=>/^(INSERT|UPDATE|DELETE)/.test(item.sql)));});
for(const body of [{},{confirmed:'true'},{confirmed:false}])test(`confirmation required ${JSON.stringify(body)}`,async()=>{assert.equal((await request('archive',body)).status,400);assert.equal(queries.length,0);});
for(const id of ['0','-1','2x','9007199254740993'])test(`invalid id ${id}`,async()=>{assert.equal((await request('archive',undefined,'owner',id)).status,400);assert.equal(queries.length,0);});
for(const kind of ['audit','commit'])test(`${kind} failure rolls back visibility and audit together`,async()=>{failure=kind;const response=await request();assert.equal(response.status,500);assert(!(await response.json()).message.includes('Private'));assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(released,1);});

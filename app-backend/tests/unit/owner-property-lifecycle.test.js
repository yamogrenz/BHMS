const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict'),express=require('express'),jwt=require('jsonwebtoken');
const oldSecret=process.env.JWT_SECRET;process.env.JWT_SECRET='owner-property-test-only';
let property,counts,extra,queries,released,failure;
const query=async(sql,values)=>{
  queries.push({sql,values});if(failure&&sql.startsWith(failure))throw Object.assign(Error('Private SQL detail'),{code:'23503'});
  if(sql.startsWith('SELECT * FROM boarding_houses'))return {rows:property&&Number(values[1])===property.owner_id?[{...property}]:[]};
  if(sql.includes('jsonb_build_object'))return {rows:[{linked_record_counts:{...counts}}]};
  if(sql.includes(' AS permit_history'))return {rows:[{...extra}]};
  if(sql.startsWith('UPDATE boarding_houses')){property={...property,owner_deactivated:values[0]};return {rows:[{...property}]};}
  if(sql.startsWith('DELETE FROM boarding_houses'))return {rows:[{id:property.id}]};
  return {rows:[]};
};
const db={query,connect:async()=>({query,release:()=>released++})};
require.cache[require.resolve('../../src/shared/http-helpers')]={id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{db}};
const lifecycle=require('../../src/features/properties/owner-property-lifecycle')(db);
let server,origin;
before(async()=>{const app=express();app.use(express.json());app.use('/owner',lifecycle.router);const auth=require('../../src/shared/auth');app.delete('/:id',auth.authenticateToken,lifecycle.deleteProperty);server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});origin=`http://127.0.0.1:${server.address().port}`;});
beforeEach(()=>{property={id:1,owner_id:7,name:'Cozy',status:'approved',owner_deactivated:false,permit_workflow_enabled:true,permit_verified_year:new Date().getFullYear()};counts={rooms:0,bookings:0,leases:0,payments:0,'visit requests':0,'payment attempts':0};extra={permit_history:0,maintenance:0,utility_bills:0};queries=[];released=0;failure=null;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;});
const request=(url,method='GET',body,role='owner',sub=7)=>fetch(origin+url,{method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({role,sub},process.env.JWT_SECRET)}`},...(body?{body:JSON.stringify(body)}:{})});
const confirmation={confirmDeletion:true,expectedStatus:'approved',expectedOwnerDeactivated:false};
test('preflight exposes linked rooms and offers no deletion when any remain',async()=>{counts.rooms=2;const res=await request('/owner/1/deletion-check');assert.equal(res.status,200);const body=await res.json();assert.equal(body.canDelete,false);assert.equal(body.linkedRecordCounts.rooms,2);assert.match(res.headers.get('cache-control'),/no-store/);assert(!queries.some(q=>/^(DELETE|UPDATE)/.test(q.sql)));});
for(const kind of ['rooms','bookings','leases','payments','visit requests'])test(`DELETE cannot bypass linked ${kind}`,async()=>{counts[kind]=1;const res=await request('/1','DELETE',confirmation);assert.equal(res.status,409);assert.equal((await res.json()).code,'PROPERTY_HAS_LINKED_RECORDS');assert(!queries.some(q=>q.sql.startsWith('DELETE')));assert.equal(queries.at(-1).sql,'ROLLBACK');assert.match(queries[1].sql,/FOR UPDATE/);assert.equal(released,1);});
test('permit history protects a property even when no rooms remain',async()=>{extra.permit_history=3;const res=await request('/1','DELETE',confirmation);assert.equal(res.status,409);assert.equal((await res.json()).linkedRecordCounts['permit review history'],3);});
test('deletes only a confirmed empty owned property under the parent lock',async()=>{const res=await request('/1','DELETE',confirmation);assert.equal(res.status,204);assert.match(queries[1].sql,/owner_id=\$2 FOR UPDATE/);assert.deepEqual(queries.find(q=>q.sql.startsWith('DELETE')).values,[1,7]);assert.equal(queries.at(-1).sql,'COMMIT');});
test('requires explicit confirmation and rejects stale state',async()=>{assert.equal((await request('/1','DELETE',{})).status,400);property.owner_deactivated=true;assert.equal((await request('/1','DELETE',confirmation)).status,409);assert(!queries.some(q=>q.sql.startsWith('DELETE')));});
test('other owners and tenants cannot inspect or modify a property',async()=>{for(const url of ['/owner/1/deletion-check']){assert.equal((await request(url,'GET',undefined,'owner',8)).status,404);assert.equal((await request(url,'GET',undefined,'tenant')).status,403);}assert.equal((await request('/1','DELETE',confirmation,'owner',8)).status,404);assert(!queries.some(q=>q.sql.startsWith('DELETE')));});
const availability=(active,expectedOwnerDeactivated=false)=>({active,expectedStatus:'approved',expectedOwnerDeactivated,confirmChange:true});
test('deactivation only changes owner availability and preserves administrative status and all records',async()=>{counts.rooms=5;counts.payments=3;const res=await request('/owner/1/availability','POST',availability(false));assert.equal(res.status,200);const body=await res.json();assert.equal(body.owner_deactivated,true);assert.equal(body.status,'approved');assert(!queries.some(q=>q.sql.startsWith('DELETE')));const write=queries.find(q=>q.sql.startsWith('UPDATE'));assert(!/SET status=/.test(write.sql));assert.deepEqual(write.values,[true,1,7]);});
test('reactivation requires admin approval even when the owner paused the property',async()=>{
  property.owner_deactivated=true;
  property.status='suspended';
  assert.equal((await request('/owner/1/availability','POST',{...availability(true,true),expectedStatus:'suspended'})).status,409);
  assert(!queries.some(q=>q.sql.startsWith('UPDATE')));
});
test('reactivates an owner-paused approved property with an expired permit',async()=>{property.permit_verified_year=2000;property.owner_deactivated=true;const res=await request('/owner/1/availability','POST',availability(true,true));assert.equal(res.status,200);assert.equal((await res.json()).owner_deactivated,false);assert.equal(property.status,'approved');});
test('foreign key failures are safe and never leak SQL details',async()=>{failure='DELETE FROM boarding_houses';const res=await request('/1','DELETE',confirmation);assert.equal(res.status,409);assert(!JSON.stringify(await res.json()).includes('Private SQL'));assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(released,1);});
test('public listing availability respects owner deactivation',()=>{
  const {ownerActiveSql}=require('../../src/features/properties/property-availability');
  assert.match(ownerActiveSql(),/owner_deactivated/);
});

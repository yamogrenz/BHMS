const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express'),jwt=require('jsonwebtoken');
const previousSecret=process.env.JWT_SECRET;process.env.JWT_SECRET='tenant-deletion-tests-only';
let records,queries,linked,failure,changed,released,snapshot;
const query=async(sql,values)=>{
  queries.push({sql,values});
  if(failure && sql.startsWith(failure))throw Object.assign(Error('Private database error'),{code:failure==='DELETE FROM bookings'?'23503':'XX000'});
  if(sql==='BEGIN')snapshot=structuredClone(records);
  if(sql==='ROLLBACK')records=structuredClone(snapshot);
  if(sql.startsWith('SELECT id,room_id FROM bookings'))return {rows:records.filter(row=>values[0].includes(row.id)&&row.tenant_id===values[1])};
  if(sql.startsWith('SELECT * FROM bookings'))return {rows:records.filter(row=>values[0].includes(row.id)&&row.tenant_id===values[1]).map(row=>changed?{...row,status:'confirmed'}:row)};
  if(sql.startsWith('SELECT EXISTS'))return {rows:[{protected:linked}]};
  if(sql.startsWith('DELETE FROM bookings')){
    const removed=records.filter(row=>values[0].includes(row.id)&&row.tenant_id===values[1]&&['cancelled','rejected'].includes(row.status));
    records=records.filter(row=>!removed.includes(row));return {rows:removed,rowCount:removed.length};
  }
  return {rows:[]};
};
require.cache[require.resolve('../../src/shared/http-helpers')]={id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{db:{query,connect:async()=>({query,release:()=>released++})},isAdmin:user=>user.role==='admin'}};
let server,url;
before(async()=>{
  const app=express();app.use(express.json());app.use('/bookings',require('../../src/features/bookings/bookings.routes.js'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}/bookings`;
});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(previousSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previousSecret;});
beforeEach(()=>{records=[{id:1,tenant_id:2,room_id:3,status:'cancelled'},{id:2,tenant_id:2,room_id:3,status:'rejected'},{id:3,tenant_id:2,room_id:4,status:'confirmed'},{id:4,tenant_id:99,room_id:3,status:'cancelled'}];queries=[];linked=false;failure='';changed=false;released=0;snapshot=null;});
const body={confirmDeletion:true,bookings:[{id:1,expectedStatus:'cancelled'},{id:2,expectedStatus:'rejected'}]};
const remove=(payload=body,role='tenant',legacy=false)=>fetch(url+(legacy?'/1':'/mine/deletions'),{method:legacy?'DELETE':'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({sub:2,role},process.env.JWT_SECRET)}`},body:JSON.stringify(payload)});

test('deletes only owned cancelled/declined records atomically without changing rooms, leases or payments',async()=>{
  const response=await remove();assert.equal(response.status,200);assert.deepEqual(await response.json(),{deletedIds:[1,2]});
  assert.deepEqual(records.map(row=>row.id),[3,4]);assert.deepEqual(queries[1].values,[[1,2],2]);
  assert.match(queries[2].sql,/ORDER BY id FOR UPDATE/);assert.match(queries[3].sql,/tenant_id=\$2 ORDER BY id FOR UPDATE/);
  const links=queries.find(row=>row.sql.startsWith('SELECT EXISTS'));assert.match(links.sql,/leases WHERE booking_id=ANY/);assert.match(links.sql,/payments WHERE booking_id=ANY/);
  const writes=queries.filter(row=>/^(DELETE|INSERT|UPDATE)/.test(row.sql));assert.equal(writes.length,1);assert.match(writes[0].sql,/tenant_id=\$2 AND status IN \('cancelled','rejected'\)/);
  assert.equal(queries.at(-1).sql,'COMMIT');assert.equal(released,1);
});
test('legacy DELETE also requires explicit confirmation and the reviewed final status',async()=>{
  assert.equal((await remove({confirmDeletion:true,expectedStatus:'cancelled'},'tenant',true)).status,200);assert.deepEqual(records.map(row=>row.id),[2,3,4]);
});
for(const role of ['owner','admin','guest'])test(`rejects ${role} without accessing inventory`,async()=>{assert.equal((await remove(body,role)).status,403);assert.equal(queries.length,0);});
for(const payload of [{},{confirmDeletion:false,bookings:body.bookings},{confirmDeletion:'true',bookings:body.bookings},{confirmDeletion:true,bookings:[]},{confirmDeletion:true,bookings:[{id:1,expectedStatus:'pending'}]},{confirmDeletion:true,bookings:[body.bookings[0],body.bookings[0]]},{confirmDeletion:true,bookings:Array.from({length:101},(_,i)=>({id:i+1,expectedStatus:'cancelled'}))}])
  test(`rejects unconfirmed or invalid selections ${JSON.stringify(payload).slice(0,75)}`,async()=>{assert.equal((await remove(payload)).status,400);assert.equal(queries.length,0);});
for(const id of [0,-1,'1junk','9007199254740993'])test(`rejects invalid booking ID ${id}`,async()=>{assert.equal((await remove({confirmDeletion:true,bookings:[{id,expectedStatus:'cancelled'}]})).status,400);assert.equal(queries.length,0);});
test('cannot delete another tenant record or a missing record in a mixed selection',async()=>{
  for(const id of [4,999]){queries=[];const before=structuredClone(records);assert.equal((await remove({confirmDeletion:true,bookings:[body.bookings[0],{id,expectedStatus:'cancelled'}]})).status,404);assert.deepEqual(records,before);assert(!queries.some(row=>row.sql.startsWith('DELETE')));}
});
for(const status of ['pending','confirmed','checked_in','completed'])test(`cannot delete ${status}, even when the client forges a final status`,async()=>{
  records[0].status=status;assert.equal((await remove()).status,409);assert.equal(records[0].status,status);assert(!queries.some(row=>row.sql.startsWith('DELETE')));
});
test('a changed status or room is rejected before deletion',async()=>{changed=true;assert.equal((await remove()).status,409);assert.deepEqual(records.map(row=>row.id),[1,2,3,4]);});
test('any lease or payment history protects the entire selection',async()=>{
  linked=true;const response=await remove();assert.equal(response.status,409);assert.match((await response.json()).message,/lease or payment history/);assert.deepEqual(records.map(row=>row.id),[1,2,3,4]);assert(!queries.some(row=>row.sql.startsWith('DELETE')));
});
for(const stage of ['DELETE FROM bookings','COMMIT'])test(`rolls back safely if ${stage} fails`,async()=>{
  failure=stage;const response=await remove();assert.equal(response.status,stage==='DELETE FROM bookings'?409:500);assert(!JSON.stringify(await response.json()).includes('Private'));assert.deepEqual(records.map(row=>row.id),[1,2,3,4]);assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(released,1);
});
test('legacy deletion cannot bypass confirmation',async()=>{assert.equal((await remove({},'tenant',true)).status,400);assert.equal(queries.length,0);});
test('requires authentication',async()=>{assert.equal((await fetch(url+'/mine/deletions',{method:'POST'})).status,401);assert.equal(queries.length,0);});

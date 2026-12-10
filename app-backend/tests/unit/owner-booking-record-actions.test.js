const {test}=require('node:test');
const assert=require('node:assert/strict');
const create=require('../../src/features/bookings/owner-record-actions');
const record=(id,status='cancelled')=>({id,status,property_status:'approved',room_id:3,tenant_id:2,number_of_occupants:1,move_in_date:'2026-10-01',move_out_date:null});
async function run(action='delete',options={}) {
  const records=options.records??[record(1),record(2,'rejected')],queries=[];
  const client={release(){queries.push({sql:'RELEASE'});},async query(sql,values){
    queries.push({sql,values});
    if(options.failure && sql.startsWith(options.failure))throw Object.assign(Error('private database error'),{code:options.errorCode});
    if(sql.startsWith('SELECT b.id,b.room_id'))return {rows:options.notOwned?[]:records};
    if(sql.includes('FOR UPDATE OF b,bh'))return {rows:options.changed?[{...records[0],status:'confirmed'},...records.slice(1)]:records};
    if(sql.includes(' AS protected'))return {rows:[{protected:!!options.linked}]};
    if(sql.startsWith('SELECT r.id,r.status'))return {rows:values[0].map(id=>({id,status:'available',capacity:5,available_slots:options.slots===undefined?5:options.slots}))};
    if(sql.includes('AS reserved_occupants'))return {rows:[{reserved_occupants:options.reserved===undefined?0:options.reserved}]};
    if(sql.startsWith('SELECT 1 FROM leases'))return {rows:options.linked?[{id:9}]:[]};
    if(sql.includes('id<>ALL'))return {rows:options.competitors??[],rowCount:(options.competitors??[]).length};
    if(sql.startsWith('DELETE FROM bookings') || sql.startsWith('UPDATE bookings'))return {rowCount:options.mismatch?0:records.length,rows:records.map(record=>({id:record.id,status:options.status??'confirmed'}))};
    return {rows:[]};
  }};
  const db={connect:async()=>client},req={user:{sub:7,role:options.role??'owner'},body:options.body??{confirmAction:true,bookings:records.map(record=>({id:record.id,expectedStatus:record.status})),...(action==='review'?{status:options.status??'confirmed',...(options.status==='rejected'?{declineReason:'Requested dates are unavailable.'}:{})}:{})}};
  const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
  await create(db,action)(req,res);return {...res,queries};
}
test('deletes only the confirmed owned declined/cancelled selection atomically',async()=>{
  const result=await run();assert.equal(result.statusCode,200);assert.deepEqual(result.body.deletedIds,[1,2]);
  assert.equal(result.queries[0].sql,'BEGIN');assert.equal(result.queries.at(-2).sql,'COMMIT');assert.equal(result.queries.at(-1).sql,'RELEASE');
  const writes=result.queries.filter(query=>/^(DELETE|UPDATE|INSERT)/.test(query.sql));assert.equal(writes.length,1);assert.match(writes[0].sql,/DELETE FROM bookings.*status IN \('rejected','cancelled'\)/);
  assert.deepEqual(writes[0].values,[[1,2]]);assert.match(result.queries[1].sql,/bh.owner_id=\$2/);assert.match(result.queries[2].sql,/ORDER BY id FOR UPDATE/);
});
for(const status of ['pending','confirmed','checked_in','completed'])test(`cannot permanently delete ${status} bookings`,async()=>{const result=await run('delete',{records:[record(1,status)]});assert.equal(result.statusCode,400);assert.equal(result.queries.length,0);});
for(const role of ['tenant','admin','guest'])test(`cannot delete as ${role}`,async()=>{const result=await run('delete',{role});assert.equal(result.statusCode,403);assert.equal(result.queries.length,0);});
for(const body of [{},{confirmAction:'true',bookings:[]},{confirmAction:true,bookings:[]},{confirmAction:true,bookings:[{id:'1bad',expectedStatus:'cancelled'}]},{confirmAction:true,bookings:[{id:1,expectedStatus:'cancelled'},{id:1,expectedStatus:'rejected'}]},{confirmAction:true,bookings:Array.from({length:101},(_,i)=>({id:i+1,expectedStatus:'rejected'}))}])test(`validates selection ${JSON.stringify(body).slice(0,80)}`,async()=>{const result=await run('delete',{body});assert.equal(result.statusCode,400);assert.equal(result.queries.length,0);});
for(const [options,code] of [[{notOwned:true},404],[{changed:true},409],[{linked:true},409]])test(`rejects complete deletion without writes ${JSON.stringify(options)}`,async()=>{const result=await run('delete',options);assert.equal(result.statusCode,code);assert(!result.queries.some(query=>/^(DELETE|UPDATE|INSERT)/.test(query.sql)));assert.equal(result.queries.at(-2).sql,'ROLLBACK');});
for(const options of [{failure:'DELETE FROM bookings'},{failure:'COMMIT'},{mismatch:true},{failure:'DELETE FROM bookings',errorCode:'23503'}])test(`rolls back failed deletion ${JSON.stringify(options)}`,async()=>{const result=await run('delete',options);assert.equal(result.statusCode,options.errorCode?409:500);assert.equal(result.queries.at(-2).sql,'ROLLBACK');assert(!JSON.stringify(result.body).includes('private database error'));});

for(const status of ['confirmed','rejected'])test(`reviews pending requests as ${status} in one transaction`,async()=>{
  const records=status==='confirmed'?[record(1,'pending')]:[record(1,'pending'),record(2,'pending')];
  const result=await run('review',{records,status});assert.equal(result.statusCode,200);assert.equal(result.body.bookings.length,records.length);
  assert.equal(result.queries.filter(query=>query.sql==='COMMIT').length,1);assert.equal(result.queries.filter(query=>query.sql.startsWith('INSERT INTO leases')).length,status==='confirmed'?1:0);
  assert.equal(result.queries.filter(query=>query.sql.includes('id<>ALL')).length,0);
});
test('confirmation changes only selected requests and never auto-declines competitors',async()=>{
  const result=await run('review',{records:[record(1,'pending')],competitors:[{id:2,status:'rejected'},{id:3,status:'rejected'}]});assert.equal(result.statusCode,200);
  assert.deepEqual(result.body.autoDeclinedIds,[]);assert.deepEqual(result.body.bookings,[{id:1,status:'confirmed'}]);
  assert(!result.queries.some(query=>query.sql.includes('id<>ALL')));
});
test('bulk approvals preserve requests in all other rooms',async()=>{
  const result=await run('review',{records:[record(1,'pending'),{...record(2,'pending'),room_id:4}]});assert.equal(result.statusCode,200);
  assert.deepEqual(result.body.bookings,[{id:1,status:'confirmed'},{id:2,status:'confirmed'}]);assert.deepEqual(result.body.autoDeclinedIds,[]);
});
test('bulk approval accepts multiple requests for one room when their occupants fit',async()=>{
  const result=await run('review',{records:[record(1,'pending'),record(2,'pending')]});assert.equal(result.statusCode,200);assert.equal(result.body.bookings.length,2);
});

test('bulk approval rejects the whole selection when combined occupants exceed remaining spots',async()=>{
  const result=await run('review',{records:[record(1,'pending'),record(2,'pending')],slots:1});assert.equal(result.statusCode,409);assert.match(result.body.message,/remain pending/);assert(!result.queries.some(query=>/^(UPDATE|INSERT)/.test(query.sql)));
});

for(const count of [0,-1,1.5,'unknown'])test('bulk approval rejects an invalid occupant count: '+count,async()=>{
  const result=await run('review',{records:[{...record(1,'pending'),number_of_occupants:count}]});assert.equal(result.statusCode,409);assert(!result.queries.some(query=>/^(UPDATE|INSERT)/.test(query.sql)));
});
test('bulk approval after a manual lease filled the room preserves pending requests',async()=>{
  const result=await run('review',{records:[record(1,'pending')],slots:0});assert.equal(result.statusCode,409);assert(!result.queries.some(query=>/^(UPDATE|INSERT)/.test(query.sql)));assert.equal(result.queries.at(-2).sql,'ROLLBACK');
});
test('bulk approval counts accepted reservations without counting pending competitors',async()=>{
  const result=await run('review',{records:[record(1,'pending')],slots:2,reserved:1});assert.equal(result.statusCode,200);
  const reservations=result.queries.find(query=>query.sql.includes('AS reserved_occupants'));assert.deepEqual(reservations.values,[3,'2026-10-01',null]);assert(!reservations.sql.includes("'pending'"));
});
for(const reserved of [2,null,'unknown'])test(`unavailable reservation capacity (${reserved}) preserves pending records`,async()=>{
  const result=await run('review',{records:[record(1,'pending')],slots:2,reserved});assert.equal(result.statusCode,409);assert.match(result.body.message,/remain pending/);assert(!result.queries.some(query=>/^(UPDATE|INSERT)/.test(query.sql)));
});
test('failed lease creation rolls back the complete review',async()=>{
  const result=await run('review',{records:[record(1,'pending')],failure:'INSERT INTO leases'});assert.equal(result.statusCode,500);assert.equal(result.queries.at(-2).sql,'ROLLBACK');assert(!result.queries.some(query=>query.sql==='COMMIT'));
});
test('rejects approving a pending record already linked to a lease',async()=>{const result=await run('review',{records:[record(1,'pending')],linked:true});assert.equal(result.statusCode,409);assert(!result.queries.some(query=>query.sql.startsWith('UPDATE')));});
test('cannot review confirmed or cancelled selections',async()=>{assert.equal((await run('review')).statusCode,400);});

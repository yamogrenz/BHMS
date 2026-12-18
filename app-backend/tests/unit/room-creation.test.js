const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'room-creation-tests-only';
let queries, insertError, approved, owns;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [] };
  if (sql.includes('FOR UPDATE OF r')) return { rows: [{
    id: 10, owner_id: 7, boarding_house_id: 1, room_number: '100', room_type: 'standard', capacity: 2,
  }] };
  if (sql.startsWith('INSERT') && !approved) return { rowCount:0, rows:[] };
  if (sql.startsWith('INSERT') || sql.startsWith('UPDATE')) {
    if (insertError) throw insertError;
    return { rowCount:1, rows:[{ id:10, boarding_house_id:values[0], room_number:values[1] }] };
  }
  throw new Error('Unexpected test query');
};
const db = { query, connect: async () => ({ query, release() {} }) };
require.cache[require.resolve('../../src/shared/http-helpers')] = { id:require.resolve('../../src/shared/http-helpers'), filename:require.resolve('../../src/shared/http-helpers'), loaded:true, exports:{ db, idParam:Number, isHouseOwner:async () => owns, getRoomWithOwner:async () => ({ id:10,owner_id:7 }), isAdmin:user => user.role === 'admin' } };
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/rooms',require('../../src/features/rooms/rooms.routes.js'));
  server = await new Promise(resolve => { const listener = app.listen(0,'127.0.0.1',() => resolve(listener)); });
  url = `http://127.0.0.1:${server.address().port}/rooms`;
});
beforeEach(() => { queries = []; insertError = null; approved = owns = true; });
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
const room = { boardingHouseId:1,roomNumber:'101',monthlyRate:1500,capacity:2 };
const send = (body = room,role = 'owner',method = 'POST') => fetch(url+(method === 'PUT' ? '/10' : ''),{ method,headers:{ 'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({ role,sub:7 },process.env.JWT_SECRET)}` },body:JSON.stringify(body) });
test('trims the room number and creates a room',async () => {
  const response = await send({ ...room,roomNumber:' 102 ' }); assert.equal(response.status,201); assert.equal((await response.json()).room_number,'102'); assert.equal(queries.find(q => q.sql.startsWith('INSERT')).values[1],'102');
});
for (const roomType of ['bedspace', 'transient']) {
  test(`rejects direct creation of a public ${roomType} listing without a saved photo`, async () => {
    const response = await send({ ...room, roomType, isPublic: true });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'ROOM_PHOTO_REQUIRED');
    assert.equal(queries.length, 0);
  });
}
for (const method of ['POST','PUT']) test(`returns a safe field-specific conflict for duplicate numbers on ${method}`,async () => {
  insertError = Object.assign(new Error('duplicate key SQL detail'),{ code:'23505',constraint:'rooms_boarding_house_id_room_number_key' });
  const response = await send(room,'owner',method); assert.equal(response.status,409);
  if (method === 'PUT') assert.equal(queries.at(-1).sql, 'ROLLBACK');
  const body = await response.json(); assert.equal(body.code,'DUPLICATE_ROOM_NUMBER'); assert.equal(body.field,'roomNumber'); assert.match(body.message,/already has a room/); assert(!JSON.stringify(body).includes('constraint'));
});
for (const number of ['', '  ', 'x'.repeat(51), {}]) test(`rejects an invalid room number ${JSON.stringify(number)}`,async () => {
  assert.equal((await send({ ...room,roomNumber:number })).status,400); assert.equal(queries.length,0);
});
test('requires ownership and inserts only while the property is approved',async () => {
  owns = false; assert.equal((await send()).status,403); assert.equal(queries.length,0);
  owns = true; approved = false; assert.equal((await send()).status,403); assert.match(queries[0].sql,/WHERE id=\$1 AND status='approved' FOR SHARE/);
});
test('does not expose database details for unexpected creation failures',async () => {
  insertError = new Error('Sensitive database details'); const response = await send(); assert.equal(response.status,500); assert.deepEqual(await response.json(),{ message:'Could not add the room. Please try again.' });
});
test('tenants cannot create rooms',async () => { assert.equal((await send(room,'tenant')).status,403); assert.equal(queries.length,0); });
for(const [type,capacity] of [['single',1],['double',2]]) {
  test(`defaults new ${type} rooms to ${capacity} slots`,async()=>{
    const {capacity:ignored,...draft}=room;
    assert.equal((await send({...draft,roomType:type})).status,201);
    assert.equal(queries.find(q=>q.sql.startsWith('INSERT')).values[6],capacity);
  });
  test(`accepts only the fixed capacity for a new ${type} room`,async()=>{
    assert.equal((await send({...room,roomType:type,capacity})).status,201);
    assert.equal(queries.find(q=>q.sql.startsWith('INSERT')).values[6],capacity);
    queries=[];
    const response=await send({...room,roomType:type,capacity:99});
    assert.equal(response.status,400);assert.equal((await response.json()).field,'capacity');
    assert.equal(queries.length,0);
  });
}
test('keeps custom capacities available for bedspace and other room types',async()=>{
  for(const roomType of ['bedspace','studio','shared']) {
    queries=[];assert.equal((await send({...room,roomType,capacity:8,rentalMode:'per_slot'})).status,201);
    assert.equal(queries.find(q=>q.sql.startsWith('INSERT')).values[6],8);
  }
});
test('new studios default to one rentable unit with a separate physical limit', async () => {
  assert.equal((await send({...room,roomType:'studio',capacity:5,monthlyRate:8000})).status,201);
  const {values} = queries.find(q=>q.sql.startsWith('INSERT'));
  assert.equal(values[4],8000);
  assert.equal(values[6],1);
  assert.equal(values[11],5);
});
for(const capacity of [0,-1,1.5,'',null,true,'bad'])test(`rejects invalid new-room capacity ${JSON.stringify(capacity)}`,async()=>{
  const response=await send({...room,roomType:'bedspace',capacity});
  assert.equal(response.status,400);assert.equal((await response.json()).field,'capacity');assert.equal(queries.length,0);
});
for(const months of [0,1,2])test(`room requirement stores ${months} deposit months and ignores raw amounts`,async()=>{
  assert.equal((await send({...room,monthlyRate:'1234.57',depositMonths:months,securityDeposit:999})).status,201);
  const values=queries.find(q=>q.sql.startsWith('INSERT')).values;
  assert.equal(values[5],123457*months/100);assert.equal(values[10],months);
});
for(const months of [null,true,-1,3,1.5,[]])test(`invalid room deposit months ${JSON.stringify(months)}`,async()=>{
  assert.equal((await send({...room,depositMonths:months})).status,400);assert.equal(queries.length,0);
});

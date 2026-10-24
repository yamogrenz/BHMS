const assert = require('node:assert/strict');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const originalSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'tenant-booking-cancel-test-secret';
let queries, booking, linked, failure, released;
const query = async (sql, values) => {
  queries.push({ sql, values });
  if (sql.startsWith('SELECT r.id')) return {rows:[{id:booking.room_id}]};
  if (sql.includes('FOR UPDATE')) return { rows: booking ? [booking] : [] };
  if (sql.startsWith('SELECT EXISTS')) return { rows: [{ protected: linked }] };
  if (sql.startsWith('UPDATE bookings')) {
    if (sql.includes('SET status=$2')) return {rows:[{...booking,status:values[1]}],rowCount:1};
    if (values.length === 6) return booking.status === 'pending' ? { rows: [{...booking,status:values[4]}], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (failure === 'write') throw new Error('Private database error');
    return { rows: [{ ...booking, status: 'cancelled' }], rowCount: failure === 'count' ? 0 : 1 };
  }
  if (sql === 'COMMIT' && failure === 'commit') throw new Error('Commit failed');
  return { rows: [], rowCount: 0 };
};
require.cache[require.resolve('../routes/helpers')] = { id: require.resolve('../routes/helpers'), filename: require.resolve('../routes/helpers'), loaded: true,
  exports: { db: { query, connect: async () => ({ query, release: () => released++ }) }, idParam: Number, getBookingWithAccess: async () => ({...booking,owner_id:7}), isAdmin: user => user.role === 'admin' } };
let server, url;
before(async () => {
  const app = express(); app.use(express.json()); app.use('/bookings', require('../routes/bookings/bookings.routes'));
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  url = `http://127.0.0.1:${server.address().port}/bookings`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
beforeEach(() => { queries = []; booking = { id: 1, room_id: 3, tenant_id: 2, status: 'pending', monthly_rate: 1500 }; linked = false; failure = ''; released = 0; });
const cancel = (body = { confirmCancellation: true }, role = 'tenant', id = '1', legacy = false) => fetch(`${url}/${id}${legacy ? '' : '/cancel'}`, { method: legacy ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ role, sub: role === 'owner' ? 7 : 2 }, process.env.JWT_SECRET)}` }, body: JSON.stringify(body) });
test('cancels only the signed-in tenant pending request atomically and preserves every linked record', async () => {
  const response = await cancel(); assert.equal(response.status, 200); assert.equal((await response.json()).status, 'cancelled');
  assert.equal(queries[0].sql, 'BEGIN'); assert.match(queries[1].sql, /b.id=\$1 AND b.tenant_id=\$2 FOR UPDATE OF b/); assert.deepEqual(queries[1].values, [1,2]);
  const writes = queries.filter(item => /^(UPDATE|DELETE|INSERT)/.test(item.sql)); assert.equal(writes.length, 1); assert.match(writes[0].sql, /AND status='pending'/); assert.deepEqual(writes[0].values,[1,2]); assert.equal(queries.at(-1).sql, 'COMMIT'); assert.equal(released,1);
});
for (const role of ['owner','admin','guest']) test(`${role} cannot use tenant cancellation`, async () => { assert.equal((await cancel(undefined,role)).status,403); assert.equal(queries.length,0); });
for (const body of [{},{confirmCancellation:false},{confirmCancellation:'true'}]) test(`requires explicit cancellation ${JSON.stringify(body)}`,async()=>{assert.equal((await cancel(body)).status,400);assert.equal(queries.length,0);});
for (const id of ['0','-1','1junk','9007199254740993']) test(`rejects invalid ID ${id}`,async()=>{assert.equal((await cancel(undefined,'tenant',id)).status,400);assert.equal(queries.length,0);});
for (const status of ['confirmed','checked_in','completed','cancelled','rejected']) test(`cannot cancel ${status} booking`,async()=>{booking.status=status;assert.equal((await cancel()).status,409);assert(!queries.some(item=>item.sql.startsWith('UPDATE')));assert.equal(queries.at(-1).sql,'ROLLBACK');});
test('another tenant or missing booking is rejected by the ownership-scoped lock',async()=>{booking=null;assert.equal((await cancel()).status,404);assert.equal(released,1);});
test('linked leases and paid or pending payments prevent cancellation',async()=>{linked=true;assert.equal((await cancel()).status,409);assert.match(queries[2].sql,/leases WHERE booking_id=\$1/);assert.match(queries[2].sql,/payment_status IN \('paid','pending'\)/);assert(!queries.some(item=>item.sql.startsWith('UPDATE')));});
test('legacy PUT cannot bypass confirmation or pending-only cancellation',async()=>{assert.equal((await cancel({status:'cancelled'},'tenant','1',true)).status,400);booking.status='confirmed';assert.equal((await cancel({status:'cancelled',confirmCancellation:true},'tenant','1',true)).status,409);});
test('confirmed legacy cancellation uses the same safe status-only update',async()=>{assert.equal((await cancel({status:'cancelled',confirmCancellation:true,monthlyRate:1,moveInDate:'2000-01-01'},'tenant','1',true)).status,200);assert.equal(queries.filter(item=>item.sql.startsWith('UPDATE')).length,1);assert(!queries.some(item=>item.sql.includes('SET move_in_date')));});
for (const kind of ['write','count','commit']) test(`fails safely on ${kind} failure`,async()=>{failure=kind;const response=await cancel();assert.equal(response.status,kind==='count'?409:500);assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(released,1);});
test('requires authentication',async()=>{assert.equal((await fetch(`${url}/1/cancel`,{method:'POST'})).status,401);assert.equal(queries.length,0);});
test('stale owner approval cannot restore a cancelled request or create its lease',async()=>{booking.status='cancelled';const response=await cancel({status:'confirmed'},'owner','1',true);assert.equal(response.status,409);assert(!queries.some(item=>/^(UPDATE|INSERT)/.test(item.sql)));assert.equal(queries.at(-1).sql,'ROLLBACK');});
test('owners can still approve a pending request and create its lease',async()=>{const response=await cancel({status:'confirmed'},'owner','1',true);assert.equal(response.status,200);assert.equal((await response.json()).status,'confirmed');assert(queries.some(item=>item.sql.includes('INSERT INTO leases')));});

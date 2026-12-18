const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express'),jwt=require('jsonwebtoken');
const {randomUUID}=require('node:crypto');
const pool=require('../../src/config/database');
const oldSecret=process.env.JWT_SECRET;
const schema='kalirent_booking_test_'+randomUUID().replaceAll('-','');
let server,origin;
async function connect(){const client=await pool.connect();await client.query(`SET search_path=${schema}`);return client;}
async function query(sql,args){const client=await connect();try{return await client.query(sql,args);}finally{client.release();}}
before(async()=>{
  assert(/^kalirent_booking_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`CREATE SCHEMA ${schema}`);
  await query('CREATE TABLE property_team_events (LIKE public.property_team_events)');
  await query(`CREATE TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,profile_image TEXT,phone_number TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT,status TEXT);
    CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT,status TEXT,capacity INTEGER,monthly_rate NUMERIC,security_deposit NUMERIC,deposit_months SMALLINT DEFAULT 0,description TEXT,gender_preference TEXT,is_furnished BOOLEAN);
    CREATE TABLE bookings(id BIGSERIAL PRIMARY KEY,booking_reference TEXT UNIQUE,room_id BIGINT REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),move_in_date DATE,move_out_date DATE,number_of_occupants INT DEFAULT 1,length_of_stay_months INT,primary_purpose TEXT,house_rules_accepted BOOLEAN,monthly_rate NUMERIC,deposit_amount NUMERIC,deposit_months SMALLINT DEFAULT 0,notes TEXT,decline_reason TEXT,reservation_state TEXT,transient_refund_cents BIGINT DEFAULT 0,status TEXT DEFAULT 'pending',created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE leases(id BIGSERIAL PRIMARY KEY,booking_id BIGINT UNIQUE REFERENCES bookings(id),tenant_id BIGINT REFERENCES users(id),owner_id BIGINT REFERENCES users(id),room_id BIGINT REFERENCES rooms(id),start_date DATE,end_date DATE,monthly_rate NUMERIC,status TEXT DEFAULT 'active');
    CREATE TABLE payments(id BIGSERIAL PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id),payment_status TEXT);
    CREATE TABLE images(id BIGSERIAL PRIMARY KEY,room_id BIGINT,image_type TEXT,file_url TEXT,created_at TIMESTAMPTZ DEFAULT NOW());`);
  await query(require('node:fs').readFileSync(require.resolve('../../database/migrations/20261219-monthly-room-rental.sql'),'utf8'));
  await query("ALTER TABLE leases ADD COLUMN rent_due_timing text DEFAULT 'lease_start', ADD COLUMN rent_due_date date");
  await query(require('node:fs').readFileSync(require.resolve('../../database/migrations/20261219-reservation-rent-schedule.sql'),'utf8'));
  const filename=require.resolve('../../src/config/database');require.cache[filename].exports={query,connect};
  process.env.JWT_SECRET='booking-queue-integration-only';
  const app=express();app.use(express.json());app.use('/bookings',require('../../src/features/bookings/bookings.routes'));app.use('/rooms',require('../../src/features/rooms/rooms.routes'));
  app.use((error,_req,res,_next)=>res.status(500).json({message:error.message}));
  server=await new Promise(resolve=>{const instance=app.listen(0,'127.0.0.1',()=>resolve(instance));});origin='http://127.0.0.1:'+server.address().port;
});
beforeEach(async()=>{
  await query('TRUNCATE images,payments,leases,bookings,rooms,boarding_houses,users RESTART IDENTITY CASCADE');
  await query(`INSERT INTO users(id,full_name,email,role) VALUES(1,'Tenant one','one@example.test','tenant'),(2,'Tenant two','two@example.test','tenant'),(3,'Tenant three','three@example.test','tenant'),(4,'Tenant four','four@example.test','tenant'),(5,'Tenant five','five@example.test','tenant'),(7,'Owner','owner@example.test','owner'),(8,'Other owner','other@example.test','owner');
    INSERT INTO boarding_houses VALUES(1,7,'Test property','approved'),(2,8,'Other property','approved');
    INSERT INTO rooms VALUES(1,1,'101','bedspace','available',3,1500,0),(2,1,'102','single','available',1,2000,0),(3,2,'103','single','available',1,2000,0);`);
});
after(async()=>{
  if(server)await new Promise(resolve=>server.close(resolve));
  assert(/^kalirent_booking_test_[a-f0-9]{32}$/.test(schema));
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
  if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;
});
async function request(method,path,body,sub=7,role='owner'){
  const response=await fetch(origin+'/bookings'+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({sub,role},process.env.JWT_SECRET)},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
}
async function apply(tenant,roomId=1,extra={}){
  return request('POST','',{roomId,moveInDate:'2026-11-01',isOpenEnded:true,primaryPurpose:'student',houseRulesAccepted:true,notes:'Keep this tenant note.',...extra},tenant,'tenant');
}
async function pending(tenant,roomId=1,extra={}){const result=await apply(tenant,roomId,extra);assert.equal(result.status,201,JSON.stringify(result.body));return result.body;}
const confirm=id=>request('PUT','/'+id,{status:'confirmed'});
test('approvals validate the first due date against each stay and preserve the chosen schedule', async () => {
  const first = await pending(1);
  const second = await pending(2,1,{moveInDate:'2026-12-10'});
  const custom = {status:'confirmed',rentDueTiming:'custom',rentDueDate:'2026-11-15'};
  const selection = {confirmAction:true,bookings:[first,second].map(({id})=>({id,expectedStatus:'pending'}))};
  assert.equal((await request('POST','/owner-reviews',{...selection,...custom})).status,400);
  assert.equal((await request('PUT','/'+first.id,{...custom,rentDueDate:'2026-02-30'})).status,400);
  assert.equal((await request('PUT','/'+first.id,{...custom,rentDueTiming:'unknown'})).status,400);
  assert.equal((await query('SELECT * FROM leases')).rowCount,0);
  assert.equal((await request('PUT','/'+first.id,custom)).status,200);
  const third = await pending(3);
  const bookings = [second,third].map(({id})=>({id,expectedStatus:'pending'}));
  assert.equal((await request('POST','/owner-reviews',{bookings,confirmAction:true,status:'confirmed',rentDueTiming:'after_first_month'})).status,200);
  const listed = (await request('GET','')).body;
  assert.equal(listed.find(row=>row.id===first.id).rent_due_date,'2026-11-15');
  assert.equal(listed.filter(row=>row.rent_due_timing==='after_first_month').length,2);
});
async function roomEdit(body,sub=7){
  const response=await fetch(origin+'/rooms/1',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({sub,role:'owner'},process.env.JWT_SECRET)},body:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
}
test('a private studio has one lease at the whole price while shared studios retain four slots', async () => {
  const entire={roomType:'studio',capacity:5,monthlyRate:8000,rentalMode:'entire_room'};
  const shared={...entire,monthlyRate:1600,rentalMode:'per_slot'};
  const updated=await roomEdit(entire);
  assert.equal(updated.status,200,JSON.stringify(updated.body));
  assert.equal(updated.body.capacity,1);
  assert.equal(updated.body.whole_room_capacity,5);
  assert.equal((await roomEdit(shared)).body.capacity,5);
  assert.equal((await roomEdit(entire)).status,200);
  const quote = {rentalMode:'entire_room', quotedRent:8000};
  assert.equal((await apply(1,1,{rentalMode:'per_slot'})).status,409);
  assert.equal((await apply(1,1,{...quote,quotedRent:1600})).status,409);
  const first = await pending(1,1,quote);
  assert.equal(first.whole_room_capacity,5);
  assert.equal((await roomEdit(shared)).status,409);
  const second = await pending(2,1,quote);
  const results = await Promise.all([confirm(first.id),confirm(second.id)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual((await query('SELECT monthly_rate::int AS rent FROM leases')).rows,[{rent:8000}]);
  assert.equal((await apply(3,1,quote)).status,409);
  await query("UPDATE bookings SET status='cancelled' WHERE status='pending'");
  assert.equal((await roomEdit(shared)).status,409);
  assert.equal((await roomEdit({capacity:4})).status,409);
  await query("UPDATE rooms SET room_type='studio',capacity=5,monthly_rate=1600 WHERE id=2");
  assert.equal((await confirm((await pending(1,2)).id)).status,200);
  const {occupancyFields,occupancyJoin} = require('../../src/features/rooms/room-occupancy');
  const inventory = await query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id IN (1,2) ORDER BY r.id`);
  assert.deepEqual(inventory.rows.map(r=>r.available_slots),[0,4]);
});
async function statuses(){return (await query('SELECT id,status,room_id,notes FROM bookings ORDER BY id')).rows;}
test('multiple tenants may apply for the same room and dates while requests remain pending',async()=>{
  await pending(1);await pending(2);await pending(3);
  assert.equal((await query("SELECT count(*)::int AS count FROM bookings WHERE room_id=1 AND status='pending'")).rows[0].count,3);
  assert.equal((await apply(1)).status,409,'Duplicate submissions by the same tenant remain blocked');
  assert.equal((await query('SELECT count(*)::int AS count FROM leases')).rows[0].count,0);
});
test('admin acceptance in a five-spot room keeps other applicants pending and allows later approval',async()=>{
  await query('UPDATE rooms SET capacity=5 WHERE id=1');
  const first=await pending(1),second=await pending(2),future=await pending(3,1,{moveInDate:'2027-08-01'}),otherRoom=await pending(4,2);
  const result=await request('PUT','/'+first.id,{status:'confirmed'},9,'admin');
  assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(result.body.autoDeclinedIds,[]);
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','pending','pending','pending']);
  assert((await statuses()).every(row=>row.notes==='Keep this tenant note.'));
  let leases=(await query('SELECT * FROM leases')).rows;assert.equal(leases.length,1);assert.equal(Number(leases[0].booking_id),Number(first.id));
  const listed=await request('GET','');assert.equal(Number(listed.body.find(row=>row.id===second.id).available_slots),4);
  assert.equal((await confirm(second.id)).status,200);
  const rows=await statuses();assert.deepEqual(rows.map(row=>row.status),['confirmed','confirmed','pending','pending']);
  assert.equal(rows.find(row=>row.id===future.id).status,'pending');assert.equal(rows.find(row=>row.id===otherRoom.id).status,'pending');
  assert.equal((await query('SELECT * FROM leases')).rows.length,2);
});

test('declining a request leaves its competitors pending',async()=>{
  const first=await pending(1);await pending(2);assert.equal((await request('PUT','/'+first.id,{status:'rejected',declineReason:'Requested dates are unavailable.'})).status,200);
  assert.deepEqual((await statuses()).map(row=>row.status),['rejected','pending']);
});
test('bulk approval across rooms only changes the selected requests, even when one room becomes full',async()=>{
  const first=await pending(1),second=await pending(2),third=await pending(3,2),fourth=await pending(4,2);
  const result=await request('POST','/owner-reviews',{confirmAction:true,status:'confirmed',bookings:[first,third].map(row=>({id:row.id,expectedStatus:'pending'}))});
  assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.bookings.length,2);assert.deepEqual(result.body.autoDeclinedIds,[]);
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','pending','confirmed','pending']);
  assert.equal((await confirm(fourth.id)).status,409);assert.equal((await statuses()).find(row=>row.id===fourth.id).status,'pending');
});

test('bulk approval accepts two applicants for the same room if capacity permits',async()=>{
  const first=await pending(1),second=await pending(2);await pending(3);
  const result=await request('POST','/owner-reviews',{confirmAction:true,status:'confirmed',bookings:[first,second].map(row=>({id:row.id,expectedStatus:'pending'}))});
  assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(result.body.autoDeclinedIds,[]);
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','confirmed','pending']);assert.equal((await query('SELECT * FROM leases')).rows.length,2);
});

test('bulk approval exceeding remaining capacity rolls back the entire selection',async()=>{
  const first=await pending(1,2),second=await pending(2,2);
  const result=await request('POST','/owner-reviews',{confirmAction:true,status:'confirmed',bookings:[first,second].map(row=>({id:row.id,expectedStatus:'pending'}))});
  assert.equal(result.status,409);assert.match(result.body.message,/remain pending/);
  assert.deepEqual((await statuses()).map(row=>row.status),['pending','pending']);assert.equal((await query('SELECT * FROM leases')).rows.length,0);
});

test('concurrent confirmations both succeed when spare capacity permits and preserve other requests',async()=>{
  const first=await pending(1),second=await pending(2);await pending(3);
  const results=await Promise.all([confirm(first.id),confirm(second.id)]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,200]);
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','confirmed','pending']);assert.equal((await query('SELECT * FROM leases')).rows.length,2);
});

test('concurrent approvals for the last spot produce one lease and leave the unsuccessful request pending',async()=>{
  const first=await pending(1,2),second=await pending(2,2);
  const results=await Promise.all([confirm(first.id),confirm(second.id)]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  const rows=await statuses();assert.equal(rows.filter(row=>row.status==='confirmed').length,1);assert.equal(rows.filter(row=>row.status==='pending').length,1);
  assert.equal((await query('SELECT * FROM leases')).rows.length,1);
  const listed=await request('GET','');assert(listed.body.every(row=>Number(row.available_slots)===0));
});

test('failed lease creation rolls back confirmation without changing any other request',async()=>{
  const first=await pending(1);await pending(2);
  await query(`CREATE FUNCTION ${schema}.deny_lease() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test lease failure'; END $$;
    CREATE TRIGGER deny_lease BEFORE INSERT ON leases FOR EACH ROW EXECUTE FUNCTION ${schema}.deny_lease();`);
  try{assert.equal((await confirm(first.id)).status,500);assert.deepEqual((await statuses()).map(row=>row.status),['pending','pending']);assert.equal((await query('SELECT * FROM leases')).rows.length,0);}
  finally{await query(`DROP TRIGGER deny_lease ON leases;DROP FUNCTION ${schema}.deny_lease();`);}
});

test('a tenant can cancel their remaining pending request after another applicant is accepted',async()=>{
  const first=await pending(1),second=await pending(2);assert.equal((await confirm(first.id)).status,200);
  const cancelled=await request('POST','/'+second.id+'/cancel',{confirmCancellation:true},2,'tenant');assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','cancelled']);assert.equal((await query('SELECT * FROM leases')).rows.length,1);
});

test('accepted leases still consume slots; failed approval does not decline other requests',async()=>{
  const first=await pending(1,2),second=await pending(2,2);
  await query("INSERT INTO bookings(booking_reference,room_id,tenant_id,status,move_in_date,monthly_rate) VALUES('MANUAL',2,3,'confirmed','2026-11-01',2000)");
  await query("INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,monthly_rate) SELECT id,tenant_id,7,room_id,move_in_date,monthly_rate FROM bookings WHERE booking_reference='MANUAL'");
  assert.equal((await confirm(first.id)).status,409);assert.equal((await apply(4,2)).status,409);
  const rows=await statuses();assert.equal(rows.find(row=>row.id===first.id).status,'pending');assert.equal(rows.find(row=>row.id===second.id).status,'pending');
});
test('new applicants may request remaining slots after an earlier confirmation, and other owners cannot choose the winner',async()=>{
  const first=await pending(1);assert.equal((await request('PUT','/'+first.id,{status:'confirmed'},8)).status,404);
  assert.equal((await confirm(first.id)).status,200);await pending(2);
  assert.deepEqual((await statuses()).map(row=>row.status),['confirmed','pending']);
});
test('room edits compute the requirement and pending bookings retain their original rule snapshot',async()=>{
  let result=await roomEdit({monthlyRate:'1234.57',depositMonths:2,securityDeposit:999});
  assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(Number(result.body.security_deposit),2469.14);assert.equal(result.body.deposit_months,2);
  const booking=await pending(1,1,{depositMonths:0,depositAmount:1});
  assert.equal(booking.deposit_months,2);assert.equal(Number(booking.deposit_amount),2469.14);
  result=await roomEdit({monthlyRate:2000,depositMonths:0});assert.equal(result.status,200);assert.equal(Number(result.body.security_deposit),0);
  const saved=(await query('SELECT deposit_months,deposit_amount FROM bookings WHERE id=$1',[booking.id])).rows[0];
  assert.equal(saved.deposit_months,2);assert.equal(Number(saved.deposit_amount),2469.14);
  assert.equal((await roomEdit({depositMonths:1},8)).status,403);
  assert.equal((await roomEdit({depositMonths:3})).status,400);
  await query('UPDATE rooms SET deposit_months=NULL,security_deposit=500 WHERE id=1');
  result=await roomEdit({monthlyRate:1800});assert.equal(result.status,200);assert.equal(result.body.deposit_months,null);assert.equal(Number(result.body.security_deposit),500);
  result=await roomEdit({depositMonths:1});assert.equal(result.status,200);assert.equal(Number(result.body.security_deposit),1800);
  assert.equal((await query('SELECT count(*)::int AS count FROM payments')).rows[0].count,0);
});

test('decline reason is required and remains separate from the tenant note, visible to that tenant',async()=>{
 const first=await pending(1),second=await pending(2);
 for(const declineReason of [undefined,'','bad',42,'x'.repeat(501)]){
  const result=await request('PUT','/'+first.id,{status:'rejected',declineReason});assert.equal(result.status,400,JSON.stringify(result.body));
 }
 assert.deepEqual((await statuses()).map(row=>row.status),['pending','pending']);
 const result=await request('PUT','/'+first.id,{status:'rejected',declineReason:'  The requested move-in date is unavailable.  '});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.decline_reason,'The requested move-in date is unavailable.');
 const list=await request('GET','',null,1,'tenant');assert.equal(list.status,200,JSON.stringify(list.body));const row=list.body.find(b=>b.id===first.id);
 assert.equal(row.decline_reason,'The requested move-in date is unavailable.');assert.equal(row.notes,'Keep this tenant note.');
 assert.equal((await statuses()).find(row=>row.id===second.id).status,'pending');
});
test('bulk decline requires a shared reason and changes only the selected owned requests',async()=>{
 const first=await pending(1),second=await pending(2),third=await pending(3);
 const body={confirmAction:true,status:'rejected',bookings:[first,second].map(row=>({id:row.id,expectedStatus:'pending'}))};
 assert.equal((await request('POST','/owner-reviews',body)).status,400);
 const result=await request('POST','/owner-reviews',{...body,declineReason:'No availability for your requested move-in dates.'});assert.equal(result.status,200,JSON.stringify(result.body));
 const rows=(await query('SELECT id,status,notes,decline_reason FROM bookings ORDER BY id')).rows;
 assert.deepEqual(rows.map(row=>row.status),['rejected','rejected','pending']);assert.equal(rows[0].decline_reason,rows[1].decline_reason);assert.equal(rows[2].decline_reason,null);assert(rows.every(row=>row.notes==='Keep this tenant note.'));
});

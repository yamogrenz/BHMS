const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),express=require('express'),jwt=require('jsonwebtoken');
const pool=require('../../src/config/database');
const {processWaitlist}=require('../../src/features/rooms/room-waitlist');
let client,db,server,url;const sent=[];
const keys=['JWT_SECRET','APP_PUBLIC_URL','RESEND_API_KEY','INVITATION_EMAIL_FROM','NODE_ENV'],saved=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
before(async()=>{
  client=await pool.connect();
  // Connection-local TEMP tables only: never migrate or mutate the public app.
  await client.query(`SET search_path=pg_temp,public;
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,email TEXT,role TEXT,is_active BOOLEAN,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,name TEXT,status TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),room_number TEXT,status TEXT,capacity INTEGER);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id),number_of_occupants INTEGER,status TEXT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id),booking_id BIGINT REFERENCES bookings(id),status TEXT);
    INSERT INTO users VALUES(1,'owner@example.test','owner',TRUE),(2,'tenant@example.test','tenant',TRUE),(3,'second@example.test','tenant',TRUE),(4,'inactive@example.test','tenant',FALSE);
    INSERT INTO boarding_houses VALUES(1,'Test House','approved');
    INSERT INTO rooms VALUES(1,1,'Room 101','available',1),(2,1,'Room 102','available',2);
    INSERT INTO bookings VALUES(1,1,1,'confirmed'),(2,2,1,'confirmed'),(3,1,1,'pending');
    INSERT INTO leases VALUES(1,1,1,'active'),(2,2,2,'active');
    ALTER TABLE rooms ADD COLUMN room_type TEXT DEFAULT 'single';`);
  const sql=fs.readFileSync(path.join(__dirname,'../../database/migrations/room-availability-waitlist.sql'),'utf8').replace('CREATE TABLE IF NOT EXISTS room_availability_waitlist','CREATE TEMP TABLE IF NOT EXISTS room_availability_waitlist');
  await client.query(sql);await client.query(sql);
  const persistence=await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['users'::regclass,'boarding_houses'::regclass,'rooms'::regclass,'bookings'::regclass,'leases'::regclass,'room_availability_waitlist'::regclass])");
  assert.equal(persistence.rows.length,6);assert(persistence.rows.every(row=>row.relpersistence==='t'));
  db={query:(...args)=>client.query(...args),connect:async()=>({query:(...args)=>client.query(...args),release(){}})};
  Object.assign(process.env,{JWT_SECRET:'waitlist-test-only',APP_PUBLIC_URL:'https://bhms.example',RESEND_API_KEY:'not-a-real-key',INVITATION_EMAIL_FROM:'alerts@example.test',NODE_ENV:'production'});
  const app=express();app.use(express.json());app.use('/rooms',require('../../src/features/rooms/waitlist.routes.js')(db));app.get('/rooms',(_req,res)=>res.json({public:true}));
  server=await new Promise(resolve=>{const instance=app.listen(0,'127.0.0.1',()=>resolve(instance));});url=`http://127.0.0.1:${server.address().port}/rooms`;
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(client)client.release();await pool.end();for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}});
const request=(route,method='GET',body,sub=2,role='tenant')=>fetch(url+route,{method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({sub,role},process.env.JWT_SECRET)}`},...(body?{body:JSON.stringify(body)}:{})});
const send=async row=>{sent.push(row);return true;};
test('public browsing is unaffected; only authenticated tenants can join their own waitlist',async()=>{
  assert.equal((await fetch(url)).status,200);assert.equal((await fetch(url+'/waitlist/mine')).status,401);
  assert.equal((await request('/waitlist/mine','GET',undefined,1,'owner')).status,403);
  for(const id of ['0','-1','junk','9007199254740993'])assert.equal((await request(`/${id}/waitlist`,'POST',{consent:true})).status,400);
  assert.equal((await request('/1/waitlist','POST',{})).status,400);assert.equal((await request('/1/waitlist','POST',{consent:true},4)).status,403);
  assert.equal((await request('/2/waitlist','POST',{consent:true})).status,409,'A partial room is not a full-room waitlist target');
  assert.equal((await request('/999/waitlist','POST',{consent:true})).status,404);
});
test('joining is persistent, account scoped, consent-based and idempotent',async()=>{
  assert.equal((await request('/1/waitlist','POST',{consent:true,tenantId:3,email:'injected@example.test'})).status,200);
  const first=(await client.query('SELECT * FROM room_availability_waitlist')).rows[0];assert.equal(Number(first.tenant_id),2);
  assert.equal((await request('/1/waitlist','POST',{consent:true})).status,200);
  assert.deepEqual((await request('/waitlist/mine').then(response=>response.json())).roomIds,[1]);
  assert.deepEqual((await request('/waitlist/mine','GET',undefined,3).then(response=>response.json())).roomIds,[]);
  assert.equal((await client.query('SELECT * FROM room_availability_waitlist')).rows.length,1);
  assert.equal((await client.query('SELECT notification_key FROM room_availability_waitlist')).rows[0].notification_key,first.notification_key);
  assert.equal((await request('/1/waitlist','POST',{consent:true},3)).status,200);
});
test('full capacity and pending booking cancellation never trigger availability mail',async()=>{
  assert.deepEqual(await processWaitlist(db,{send}),{sent:0,failed:0});
  await client.query("UPDATE bookings SET status='cancelled' WHERE id=3");
  assert.deepEqual(await processWaitlist(db,{send}),{sent:0,failed:0});assert.equal(sent.length,0);
});
test('leaving affects only the requesting tenant; a real lease release emails the remaining waiter once',async()=>{
  assert.equal((await request('/1/waitlist','DELETE')).status,200);
  await client.query("UPDATE leases SET status='ended' WHERE id=1; UPDATE bookings SET status='completed' WHERE id=1");
  assert.deepEqual(await processWaitlist(db,{send}),{sent:1,failed:0});assert.equal(sent[0].email,'second@example.test');
  assert.deepEqual(await processWaitlist(db,{send}),{sent:0,failed:0});
  assert.deepEqual((await request('/waitlist/mine','GET',undefined,3).then(response=>response.json())).roomIds,[]);
  assert.equal((await request('/1/waitlist','POST',{consent:true})).status,409);
});
test('rejoining after a new full occupancy starts a new one-time subscription, and failures remain retryable',async()=>{
  await client.query("UPDATE leases SET status='active' WHERE id=1; UPDATE bookings SET status='confirmed' WHERE id=1");
  const old=(await client.query('SELECT notification_key FROM room_availability_waitlist WHERE tenant_id=3')).rows[0].notification_key;
  assert.equal((await request('/1/waitlist','POST',{consent:true},3)).status,200);
  assert.notEqual((await client.query('SELECT notification_key FROM room_availability_waitlist WHERE tenant_id=3')).rows[0].notification_key,old);
  await client.query("UPDATE bookings SET status='cancelled' WHERE id=1");
  assert.deepEqual(await processWaitlist(db,{send:async()=>false}),{sent:0,failed:1});
  assert.deepEqual(await processWaitlist(db,{send}),{sent:0,failed:0},'Failed email is deferred rather than sent repeatedly');
  assert.deepEqual(await processWaitlist(db,{send:async()=>({sent:false,errorCode:'sender_domain_unverified'}),retryNow:true}),{sent:0,failed:1},'Manual recovery attempts each subscriber at most once per batch, even on failure');
  assert.equal((await client.query("SELECT last_error_code FROM room_availability_waitlist WHERE status='waiting'")).rows[0].last_error_code,'sender_domain_unverified');
  await client.query("UPDATE room_availability_waitlist SET next_attempt_at=NOW()-INTERVAL '1 minute' WHERE status='waiting'");
  await client.query("UPDATE boarding_houses SET status='suspended' WHERE id=1");assert.equal((await processWaitlist(db,{send})).sent,0);
  await client.query("UPDATE boarding_houses SET status='approved' WHERE id=1; UPDATE users SET is_active=FALSE WHERE id=3");assert.equal((await processWaitlist(db,{send})).sent,0);
  await client.query("UPDATE users SET is_active=TRUE WHERE id=3");assert.equal((await processWaitlist(db,{send})).sent,1);
});
test('missing mail configuration cannot produce a fake successful subscription or send mail',async()=>{
  delete process.env.RESEND_API_KEY;
  assert.equal((await request('/1/waitlist','POST',{consent:true})).status,503);
  assert.deepEqual(await processWaitlist(db,{send:()=>{throw Error('must not send');}}),{sent:0,failed:0});
});

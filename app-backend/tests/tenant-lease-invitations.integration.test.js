const assert=require('node:assert/strict');
const {test,before,after}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const express=require('express'),jwt=require('jsonwebtoken');
const pool=require('../db');
const {manilaToday}=require('../routes/payments/rent-reminders');
const {occupancyJoin,occupancyFields}=require('../routes/rooms/room-occupancy');
let client,server,url,sqlErrors=[];const mails=[];
const originalFetch=globalThis.fetch;
const envNames=['JWT_SECRET','APP_PUBLIC_URL','RESEND_API_KEY','INVITATION_EMAIL_FROM','NODE_ENV'];
const originalEnv=Object.fromEntries(envNames.map(name=>[name,process.env[name]]));
before(async()=>{
  // All fixtures, indexes and sequences are connection-local TEMP objects.
  // This test never migrates or mutates public application tables.
  client=await pool.connect();
  await client.query(`SET search_path=pg_temp,public;
    CREATE TEMP TABLE users(id BIGSERIAL PRIMARY KEY,full_name VARCHAR(150) NOT NULL,email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,phone_number TEXT,role TEXT NOT NULL,is_active BOOLEAN DEFAULT TRUE,owner_verification_status TEXT DEFAULT 'not_required',updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE boarding_houses(id SERIAL PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT,status TEXT,rules TEXT,address_line TEXT,barangay TEXT,municipality TEXT,province TEXT);
    CREATE TEMP TABLE rooms(id SERIAL PRIMARY KEY,boarding_house_id INTEGER REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT,status TEXT,capacity INTEGER,monthly_rate NUMERIC(12,2));
    CREATE TEMP TABLE bookings(id SERIAL PRIMARY KEY,booking_reference TEXT,room_id INTEGER REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),move_in_date DATE,move_out_date DATE,number_of_occupants INTEGER,primary_purpose TEXT,house_rules_accepted BOOLEAN,monthly_rate NUMERIC(12,2),deposit_amount NUMERIC(12,2),status TEXT,notes TEXT,length_of_stay_months INTEGER,updated_at TIMESTAMPTZ DEFAULT NOW(),CHECK(move_out_date IS NULL OR move_out_date>move_in_date));
    CREATE TEMP TABLE leases(id SERIAL PRIMARY KEY,booking_id INTEGER UNIQUE REFERENCES bookings(id),tenant_id BIGINT REFERENCES users(id),owner_id BIGINT REFERENCES users(id),room_id INTEGER REFERENCES rooms(id),start_date DATE,end_date DATE,monthly_rate NUMERIC(12,2),status VARCHAR(20) DEFAULT 'active' CHECK(status IN ('active','ended','cancelled','terminated')),created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE payments(id SERIAL PRIMARY KEY,booking_id INTEGER REFERENCES bookings(id),rent_month DATE,amount NUMERIC(12,2),payment_for TEXT,payment_status TEXT,gateway_livemode BOOLEAN);`);
  const persistence=await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['users'::regclass,'boarding_houses'::regclass,'rooms'::regclass,'bookings'::regclass,'leases'::regclass,'payments'::regclass])");
  assert.equal(persistence.rows.length,6);assert(persistence.rows.every(row=>row.relpersistence==='t'));
  const migration=fs.readFileSync(path.join(__dirname,'../migrations/tenant-lease-invitations.sql'),'utf8').replace('CREATE TABLE IF NOT EXISTS tenant_lease_invitations','CREATE TEMP TABLE IF NOT EXISTS tenant_lease_invitations');
  await client.query(migration);await client.query(migration); // Idempotent upgrade of old lease constraints.
  assert.equal((await client.query("SELECT relpersistence FROM pg_class WHERE oid='tenant_lease_invitations'::regclass")).rows[0].relpersistence,'t');
  await client.query(`INSERT INTO users(full_name,email,password_hash,role) VALUES('Owner','owner@example.test','unused','owner');
    INSERT INTO boarding_houses(owner_id,name,status,rules) VALUES(1,'Test House','approved','No smoking.');
    INSERT INTO rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'Room 101','bedspace','available',5,1500),(1,'Room 102','single','available',1,2000);`);
  const query=async(...args)=>{try{return await client.query(...args);}catch(error){sqlErrors.push({message:error.message,sql:String(args[0]).slice(0,160)});throw error;}};
  const db={query,connect:async()=>({query,release(){}})};
  require.cache[require.resolve('../db')]={id:require.resolve('../db'),filename:require.resolve('../db'),loaded:true,exports:db};
  require.cache[require.resolve('../routes/helpers')]={id:require.resolve('../routes/helpers'),filename:require.resolve('../routes/helpers'),loaded:true,exports:{db,isAdmin:user=>user.role==='admin'}};
  Object.assign(process.env,{JWT_SECRET:'temporary-invitation-integration',APP_PUBLIC_URL:'https://bhms.example',RESEND_API_KEY:'not-a-real-key',INVITATION_EMAIL_FROM:'invites@bhms.example',NODE_ENV:'production'});
  globalThis.fetch=async(target,options)=>{
    if(String(target)==='https://api.resend.com/emails'){mails.push(JSON.parse(options.body));return new Response(JSON.stringify({id:'test-email-'+mails.length}),{status:200});}
    return originalFetch(target,options);
  };
  const app=express();app.use(express.json());app.use('/leases',require('../routes/leases/leases.routes'));app.use('/auth',require('../routes/auth/auth.routes'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));globalThis.fetch=originalFetch;for(const name of envNames){if(originalEnv[name]===undefined)delete process.env[name];else process.env[name]=originalEnv[name];}if(client)client.release();await pool.end();});
const request=(route,body,method='POST',owner=true)=>fetch(url+route,{method,headers:{'Content-Type':'application/json',...(owner?{Authorization:`Bearer ${jwt.sign({sub:1,role:'owner'},process.env.JWT_SECRET)}`}:{})},body:JSON.stringify(body)});
const json=async(response,status)=>{const value=await response.json();assert.equal(response.status,status,JSON.stringify({value,sqlErrors}));return value;};
const slots=async(id)=>(await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`,[id])).rows[0].available_slots;
const mailToken=()=>mails.at(-1).text.match(/#invitation=([A-Za-z0-9_-]{43})/)[1];
test('real PostgreSQL: invite, reserve, resend, claim, end/delete, and cancellation preserve identity and history',async()=>{
  const body={roomId:1,tenantEmail:' Invited@example.test ',startDate:'2026-01-01',monthlyRate:1500,depositAmount:0,termsConfirmed:true};
  const lease=await json(await request('/leases',body),201);assert.equal(lease.status,'pending_verification');assert.equal(lease.invitation.delivery_status,'sent');assert.equal(await slots(1),4);const firstToken=mailToken();
  const shared=await json(await request('/leases',{...body,tenantEmail:'shared-room@example.test'}),201);
  assert.equal(await slots(1),3,'A second tenant may reserve a partially occupied room');
  await json(await request(`/leases/${shared.id}/invitation/cancel`,{confirmCancel:true}),200);assert.equal(await slots(1),4);
  let user=(await client.query('SELECT * FROM users WHERE id=$1',[lease.tenant_id])).rows[0];assert.equal(user.account_status,'pending_invitation');assert.equal(user.is_active,false);assert.equal(user.email,'invited@example.test');
  await json(await request(`/leases/${lease.id}/invitation`,{}),429);
  await client.query("UPDATE pg_temp.tenant_lease_invitations SET created_at=NOW()-INTERVAL '2 minutes' WHERE lease_id=$1",[lease.id]);
  await json(await request(`/leases/${lease.id}/invitation`,{}),200);const token=mailToken();assert.notEqual(token,firstToken);
  await json(await request('/auth/tenant-invitations/preview',{token:firstToken},'POST',false),410);
  const preview=await json(await request('/auth/tenant-invitations/preview',{token},'POST',false),200);assert.equal(preview.email,user.email);
  const claimed=await json(await request('/auth/tenant-invitations/claim',{token,fullName:'Maria Tenant',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:preview.leases.map(record=>record.id)},'POST',false),201);
  assert.equal(String(claimed.user.id),String(lease.tenant_id));assert.equal(claimed.user.email,user.email);assert.equal(claimed.user.password_hash,undefined);assert.equal(await slots(1),4);
  user=(await client.query('SELECT * FROM users WHERE id=$1',[lease.tenant_id])).rows[0];assert.equal(user.is_active,true);assert.equal(user.account_status,'active');
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[lease.id])).rows[0].status,'active');
  await json(await request('/auth/tenant-invitations/claim',{token,fullName:'Replay',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:[lease.id]},'POST',false),410);
  await json(await request(`/leases/${lease.id}/invitation/cancel`,{confirmCancel:true}),409);
  await json(await request(`/leases/${lease.id}/end`,{endDate:manilaToday()}),200);assert.equal(await slots(1),5);
  await json(await request(`/leases/${lease.id}`,{confirmDeletion:true},'DELETE'),200);
  assert((await client.query('SELECT lease_id,used_at FROM tenant_lease_invitations WHERE tenant_id=$1',[lease.tenant_id])).rows.every(row=>row.lease_id===null&&row.used_at));
  assert.equal((await client.query('SELECT status FROM bookings WHERE id=$1',[lease.booking_id])).rows[0].status,'completed');
  const unclaimed=await json(await request('/leases',{...body,roomId:2,tenantEmail:'second@example.test',numberOfOccupants:1}),201);const cancelledToken=mailToken();assert.equal(await slots(2),0);
  await json(await request(`/leases/${unclaimed.id}/invitation/cancel`,{confirmCancel:true}),200);assert.equal(await slots(2),1);
  await json(await request('/auth/tenant-invitations/preview',{token:cancelledToken},'POST',false),410);
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[unclaimed.id])).rows[0].status,'cancelled');assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count,0);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

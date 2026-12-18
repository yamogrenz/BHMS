const authFixture=require('../helpers/auth-fixture');
require('../helpers/password-breach-mock');
const assert=require('node:assert/strict');
const {test,before,after}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const express=require('express'),jwt=require('jsonwebtoken');
const pool=require('../../src/config/database');
const {manilaToday}=require('../../src/features/payments/rent-reminders');
const {occupancyJoin,occupancyFields}=require('../../src/features/rooms/room-occupancy');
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
      password_hash TEXT NOT NULL,phone_number TEXT,role TEXT NOT NULL,is_active BOOLEAN DEFAULT TRUE,owner_verification_status TEXT DEFAULT 'not_required',updated_at TIMESTAMPTZ DEFAULT NOW(),profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id SERIAL PRIMARY KEY,owner_id BIGINT REFERENCES users(id),name TEXT,status TEXT,rules TEXT,address_line TEXT,barangay TEXT,municipality TEXT,province TEXT);
    CREATE TEMP TABLE rooms(id SERIAL PRIMARY KEY,boarding_house_id INTEGER REFERENCES boarding_houses(id),room_number TEXT,room_type TEXT,status TEXT,capacity INTEGER,monthly_rate NUMERIC(12,2));
    CREATE TEMP TABLE bookings(id SERIAL PRIMARY KEY,booking_reference TEXT,room_id INTEGER REFERENCES rooms(id),tenant_id BIGINT REFERENCES users(id),move_in_date DATE,move_out_date DATE,number_of_occupants INTEGER,primary_purpose TEXT,house_rules_accepted BOOLEAN,monthly_rate NUMERIC(12,2),deposit_amount NUMERIC(12,2),status TEXT,notes TEXT,length_of_stay_months INTEGER,updated_at TIMESTAMPTZ DEFAULT NOW(),CHECK(move_out_date IS NULL OR move_out_date>move_in_date));
    CREATE TEMP TABLE leases(id SERIAL PRIMARY KEY,booking_id INTEGER UNIQUE REFERENCES bookings(id),tenant_id BIGINT REFERENCES users(id),owner_id BIGINT REFERENCES users(id),room_id INTEGER REFERENCES rooms(id),start_date DATE,end_date DATE,monthly_rate NUMERIC(12,2),status VARCHAR(20) DEFAULT 'active' CHECK(status IN ('active','ended','cancelled','terminated')),created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE room_utility_charges(id SERIAL PRIMARY KEY,booking_id INTEGER,tenant_id BIGINT,electricity_cents BIGINT,water_cents BIGINT);
    CREATE TEMP TABLE payments(id SERIAL PRIMARY KEY,booking_id INTEGER REFERENCES bookings(id),utility_charge_id INTEGER,rent_month DATE,amount NUMERIC(12,2),payment_for TEXT,payment_status TEXT,gateway_livemode BOOLEAN);`);
  await client.query(`CREATE TEMP TABLE images(id BIGSERIAL PRIMARY KEY,room_id INTEGER,image_type TEXT,file_url TEXT,created_at TIMESTAMPTZ DEFAULT NOW())`);
  await client.query(`CREATE TEMP TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT NOT NULL REFERENCES users(id),event_key TEXT NOT NULL,kind VARCHAR(20) NOT NULL,record_id BIGINT NOT NULL,message TEXT NOT NULL,target JSONB NOT NULL,read_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW(),UNIQUE(recipient_id,event_key))`);
  assert.equal((await client.query("SELECT relpersistence FROM pg_class WHERE oid='account_notifications'::regclass")).rows[0].relpersistence,'t');
  assert.equal((await client.query("SELECT relpersistence FROM pg_class WHERE oid='images'::regclass")).rows[0].relpersistence,'t');
  const persistence=await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['users'::regclass,'boarding_houses'::regclass,'rooms'::regclass,'bookings'::regclass,'leases'::regclass,'payments'::regclass])");
  assert.equal(persistence.rows.length,6);assert(persistence.rows.every(row=>row.relpersistence==='t'));
  const migration=fs.readFileSync(path.join(__dirname,'../../database/migrations/tenant-lease-invitations.sql'),'utf8').replace('CREATE TABLE IF NOT EXISTS tenant_lease_invitations','CREATE TEMP TABLE IF NOT EXISTS tenant_lease_invitations');
  await client.query(migration);await client.query(migration);
  await client.query(fs.readFileSync(path.join(__dirname,'../../database/migrations/20261219-monthly-room-rental.sql'),'utf8'));
  const dueMigration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261031-zz-lease-rent-due-timing.sql'),'utf8');
  await client.query(dueMigration);await client.query(dueMigration);
  const firstDueMigration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261031-zzz-lease-first-due-date.sql'),'utf8');
  await client.query(firstDueMigration);await client.query(firstDueMigration);
  await client.query('ALTER TABLE rooms ADD COLUMN security_deposit NUMERIC DEFAULT 0');
  await client.query(`ALTER TABLE leases ADD COLUMN public_reference TEXT DEFAULT 'LSE-TEMP';
    CREATE TEMP TABLE owner_lease_archives(lease_id BIGINT,owner_id BIGINT,archived_by BIGINT,archived_at TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY(lease_id,owner_id));
    CREATE TEMP TABLE lease_lifecycle_events(id BIGSERIAL,lease_id BIGINT,lease_reference TEXT,booking_id BIGINT,owner_id BIGINT,actor_id BIGINT,action TEXT,reason TEXT,review_reference TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE lease_change_events(id BIGSERIAL,lease_reference TEXT,actor_id BIGINT,action TEXT,changes JSONB,created_at TIMESTAMPTZ DEFAULT NOW());`);
  assert.equal((await client.query("SELECT relpersistence FROM pg_class WHERE oid='lease_change_events'::regclass")).rows[0].relpersistence,'t');
  const depositMigration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261031-zzzz-deposit-month-rules.sql'),'utf8');
  await client.query(depositMigration);await client.query(depositMigration); // Idempotent upgrade of old lease constraints.
  assert.equal((await client.query("SELECT relpersistence FROM pg_class WHERE oid='tenant_lease_invitations'::regclass")).rows[0].relpersistence,'t');
  await client.query(`INSERT INTO users(full_name,email,password_hash,role) VALUES('Owner','owner@example.test','unused','owner');
    INSERT INTO boarding_houses(owner_id,name,status,rules) VALUES(1,'Test House','approved','No smoking.');
    INSERT INTO rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'Room 101','bedspace','available',5,1500),(1,'Room 102','single','available',1,2000);`);
  await client.query(`INSERT INTO images(room_id,image_type,file_url)
    SELECT 1,'room','/uploads/room/room-101-'||number||'.webp' FROM generate_series(1,6) number;
    INSERT INTO images(room_id,image_type,file_url) VALUES(1,'permit','PRIVATE-PERMIT'),(99,'room','OTHER-ROOM-PHOTO');`);
  await authFixture.install(client);
  const query=async(...args)=>{try{return await client.query(...args);}catch(error){sqlErrors.push({message:error.message,sql:String(args[0]).slice(0,160)});throw error;}};
  const db={query,connect:async()=>({query,release(){}})};
  require.cache[require.resolve('../../src/config/database')]={id:require.resolve('../../src/config/database'),filename:require.resolve('../../src/config/database'),loaded:true,exports:db};
  require.cache[require.resolve('../../src/shared/http-helpers')]={id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{db,isAdmin:user=>user.role==='admin'}};
  Object.assign(process.env,{JWT_SECRET:'temporary-invitation-integration',APP_PUBLIC_URL:'https://bhms.example',RESEND_API_KEY:'not-a-real-key',INVITATION_EMAIL_FROM:'invites@bhms.example',NODE_ENV:'production'});
  globalThis.fetch=async(target,options)=>{
    if(String(target)==='https://api.resend.com/emails'){mails.push(JSON.parse(options.body));return new Response(JSON.stringify({id:'test-email-'+mails.length}),{status:200});}
    return originalFetch(target,options);
  };
  const app=express();app.use(express.json());app.use('/leases',require('../../src/features/leases/leases.routes.js'));app.use('/auth',require('../../src/features/auth/auth.routes.js'));
  const {authenticateToken}=require('../../src/shared/auth');
  app.put('/bookings/:id',authenticateToken,require('../../src/features/bookings/booking-review')(db));
  app.post('/bookings/owner-reviews',authenticateToken,require('../../src/features/bookings/owner-record-actions')(db,'review'));
  app.post('/bookings/mine/deletions',authenticateToken,require('../../src/features/bookings/tenant-deletions')(db));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));globalThis.fetch=originalFetch;for(const name of envNames){if(originalEnv[name]===undefined)delete process.env[name];else process.env[name]=originalEnv[name];}if(client)client.release();await pool.end();});
const request=(route,body,method='POST',owner=true)=>fetch(url+route,{method,headers:{'Content-Type':'application/json',Origin:'https://bhms.example','X-KALIrent-Session':'1',...(owner?{Authorization:`Bearer ${jwt.sign({sub:1,role:'owner'},process.env.JWT_SECRET)}`}:{})},body:JSON.stringify(route==='/auth/tenant-invitations/claim'?{legal:require('../helpers/legal-fixture').acknowledgment(),...body}:body)});
const json=async(response,status)=>{const value=await response.json();assert.equal(response.status,status,JSON.stringify({value,sqlErrors}));return value;};
const slots=async(id)=>(await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`,[id])).rows[0].available_slots;
const mailToken=()=>mails.at(-1).text.match(/#invitation=([A-Za-z0-9_-]{43})/)[1];

test('real PostgreSQL: existing tenants keep the original start and only bill from the chosen date', async () => {
  const email = 'existing-tenant@example.test';
  await client.query(`INSERT INTO pg_temp.users(full_name,email,password_hash,role)
    VALUES('Existing tenant',$1,'unused','tenant')`, [email]);
  const { rows: [room] } = await client.query(`INSERT INTO pg_temp.rooms
    (boarding_house_id,room_number,room_type,status,capacity,monthly_rate)
    VALUES(1,'Existing tenant test','double','available',4,1500) RETURNING id`);
  const beforePayments = (await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.payments')).rows[0].count;
  const input = {
    roomId: room.id, tenantEmail: email, existingTenancy: true, startDate: '2020-08-01',
    rentDueTiming: 'custom', rentDueDate: '2020-12-01', monthlyRate: 1500, depositMonths: 1, termsConfirmed: true,
  };
  const lease = await json(await request('/leases', input), 201);
  assert.equal(lease.status, 'active');
  assert.equal(lease.start_date, input.startDate);
  assert.equal(lease.first_rent_due_date, input.rentDueDate);
  assert.equal(lease.deposit_amount, '1500.00');
  const { invoiceGroups } = require('../../src/features/payments/monthly-bills');
  const invoices = invoiceGroups([lease], [], '2020-12-01').flatMap(group => group.items);
  assert.deepEqual(invoices.map(invoice => invoice.due_date), ['2020-12-01']);

  const conflicts = await json(await request('/leases', input), 409);
  assert.match(conflicts.message, /Open the existing lease/);
  assert.equal(await slots(room.id), 3);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.payments')).rows[0].count, beforePayments);
  assert.equal(sqlErrors.length, 0, JSON.stringify(sqlErrors));
});

test('real PostgreSQL: deferred and custom schedules survive claim, validate dates and keep receipts intact',async()=>{
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'First due test','double','available',2,1500) RETURNING id")).rows[0];
  const beforePayments=(await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count;
  for(const timing of ['after_first_month','custom']){
    const dueDate=timing==='custom'?'2026-12-25':null;
    const lease=await json(await request('/leases',{roomId:room.id,tenantEmail:timing+'-first@example.test',startDate:'2026-10-14',monthlyRate:1500,depositAmount:0,termsConfirmed:true,rentDueTiming:timing,rentDueDate:dueDate}),201);
    assert.equal(lease.rent_due_timing,timing);assert.equal(lease.rent_due_date,dueDate);
    const first=timing==='custom'?'2026-12-25':'2026-11-14';assert.equal(lease.first_rent_due_date,first);
    const token=mailToken();const preview=await json(await request('/auth/tenant-invitations/preview',{token},'POST',false),200);
    assert.equal(preview.rent_due_date,dueDate);assert.equal(preview.leases[0].rent_due_date,dueDate);
    const claimed=await json(await request('/auth/tenant-invitations/claim',{token,fullName:'First Due Tenant',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:[lease.id]},'POST',false),201);
    const read=await json(await fetch(url+'/leases',{headers:{Authorization:`Bearer ${jwt.sign({sub:claimed.user.id,role:'tenant'},process.env.JWT_SECRET)}`}}),200);
    const record=read.find(row=>row.id===lease.id);assert.equal(record.first_rent_due_date,first);
    const {withBilling}=require('../../src/features/leases/lease-billing');
    assert.equal(withBilling(record,'2026-10-31').current_payment_status,'not_due');
    const draft={confirmEdit:true,expectedVersion:record.edit_version,monthlyRate:1500,depositAmount:0,numberOfOccupants:1,endDate:null,notes:'',rentDueTiming:'custom',rentDueDate:'2026-12-26'};
    await json(await request('/leases/'+lease.id,{...draft,rentDueDate:'2026-10-13'},'PUT'),400);
    const updated=await json(await request('/leases/'+lease.id,draft,'PUT'),200);
    assert.equal(updated.rent_due_date,'2026-12-26');assert.equal(updated.first_rent_due_date,'2026-12-26');assert.notEqual(updated.edit_version,record.edit_version);
    await json(await request('/leases/'+lease.id,draft,'PUT'),409);
  }
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count,beforePayments);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

test('real PostgreSQL: chosen rent schedules survive invitation, claim and versioned edits without creating payments',async()=>{
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'Schedule test','double','available',2,1500) RETURNING id")).rows[0];
  for(const timing of ['month_start','month_end']){
    const lease=await json(await request('/leases',{roomId:room.id,tenantEmail:timing+'@example.test',startDate:'2026-10-14',monthlyRate:1500,depositAmount:0,termsConfirmed:true,rentDueTiming:timing}),201);
    assert.equal(lease.rent_due_timing,timing);
    const token=mailToken();
    const preview=await json(await request('/auth/tenant-invitations/preview',{token},'POST',false),200);
    assert.equal(preview.rent_due_timing,timing);assert.equal(preview.leases[0].rent_due_timing,timing);
    const claimed=await json(await request('/auth/tenant-invitations/claim',{token,fullName:'Schedule Tenant',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:[lease.id]},'POST',false),201);
    const read=await json(await fetch(url+'/leases',{headers:{Authorization:`Bearer ${jwt.sign({sub:claimed.user.id,role:'tenant'},process.env.JWT_SECRET)}`}}),200);
    const record=read.find(row=>row.id===lease.id);assert.equal(record.rent_due_timing,timing);
    const next=timing==='month_start'?'month_end':'month_start';
    const draft={confirmEdit:true,expectedVersion:record.edit_version,monthlyRate:1500,depositAmount:0,numberOfOccupants:1,endDate:null,notes:'',rentDueTiming:next};
    const edited=await json(await request('/leases/'+lease.id,draft,'PUT'),200);
    assert.equal(edited.rent_due_timing,next);assert.notEqual(edited.edit_version,record.edit_version);
    await json(await request('/leases/'+lease.id,draft,'PUT'),409);
    const {withBilling}=require('../../src/features/leases/lease-billing');
    const billing=withBilling(edited,'2026-11-01');
    assert.equal(billing.current_due_date,next==='month_start'?'2026-11-01':'2026-11-30');
  }
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count,0);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});
test('real PostgreSQL: invite, reserve, resend, claim, end/archive, and cancellation preserve identity and history',async()=>{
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
  const expectedPhotos=[6,5,4,3,2].map(number=>'/uploads/room/room-101-'+number+'.webp');
  assert.deepEqual(preview.room_image_urls,expectedPhotos);assert.deepEqual(preview.leases[0].room_image_urls,expectedPhotos);
  assert(!JSON.stringify(preview).includes('PRIVATE-PERMIT'));assert(!JSON.stringify(preview).includes('OTHER-ROOM-PHOTO'));
  const claimBody={token,fullName:'Maria Tenant',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:preview.leases.map(record=>record.id)};
  for(const legal of [null,{...require('../helpers/legal-fixture').acknowledgment(),privacyNoticeVersion:'old'}])await json(await request('/auth/tenant-invitations/claim',{...claimBody,legal},'POST',false),legal?409:400);
  assert.equal((await client.query('SELECT account_status FROM users WHERE id=$1',[lease.tenant_id])).rows[0].account_status,'pending_invitation');
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[lease.id])).rows[0].status,'pending_verification');
  assert.equal(Number((await client.query('SELECT count(*) FROM account_legal_acknowledgments WHERE user_id=$1',[lease.tenant_id])).rows[0].count),0);
  const claimed=await json(await request('/auth/tenant-invitations/claim',{token,fullName:'Maria Tenant',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:preview.leases.map(record=>record.id)},'POST',false),201);
  assert.equal(String(claimed.user.id),String(lease.tenant_id));assert.equal(claimed.user.email,user.email);assert.equal(claimed.user.password_hash,undefined);assert.equal(await slots(1),4);
  const legalRows=(await client.query('SELECT document_kind,source FROM account_legal_acknowledgments WHERE user_id=$1 ORDER BY document_kind',[lease.tenant_id])).rows;
  assert.deepEqual(legalRows,[{document_kind:'privacy_notice',source:'invitation'},{document_kind:'terms_of_use',source:'invitation'}]);
  user=(await client.query('SELECT * FROM users WHERE id=$1',[lease.tenant_id])).rows[0];assert.equal(user.is_active,true);assert.equal(user.account_status,'active');
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[lease.id])).rows[0].status,'active');
  await json(await request('/auth/tenant-invitations/claim',{token,fullName:'Replay',phoneNumber:'09171234567',password:'test-password-123',termsAccepted:true,leaseIds:[lease.id]},'POST',false),410);
  await json(await request(`/leases/${lease.id}/invitation/cancel`,{confirmCancel:true}),409);
  await client.query('INSERT INTO room_utility_charges(booking_id,tenant_id,electricity_cents,water_cents) VALUES ($1,$2,10000,3500)',[lease.booking_id,lease.tenant_id]);
  const ended=await json(await request(`/leases/${lease.id}/end`,{endDate:'2026-02-01'}),200);
  assert.equal(await slots(1),5);
  assert.equal(ended.settlement.rent_cents,150000);
  assert.equal(ended.settlement.utility_cents,13500);
  assert.equal(ended.settlement.balance_cents,163500);
  assert.equal(ended.utility_charges,undefined);
  await json(await request(`/leases/${lease.id}/end`,{endDate:'2026-02-01'}),409);
  const notices = (await client.query(`SELECT recipient_id,message,target FROM pg_temp.account_notifications
    WHERE record_id=$1 AND event_key LIKE 'lease-ended:%'`, [lease.id])).rows;
  assert.equal(notices.length,1);
  assert.equal(String(notices[0].recipient_id),String(lease.tenant_id));
  assert.deepEqual(notices[0].target,{type:'lease',recordId:Number(lease.id)});
  assert.match(notices[0].message,/Your owner ended your lease for Room 101/);
  assert.ok(notices[0].message.includes(ended.public_reference));
  await json(await request(`/leases/${lease.id}`,{confirmDeletion:true},'DELETE'),403);
  await json(await request(`/leases/${lease.id}/archive`,{confirmed:true}),200);
  assert((await client.query('SELECT lease_id,used_at FROM tenant_lease_invitations WHERE tenant_id=$1',[lease.tenant_id])).rows.every(row=>row.lease_id===lease.id&&row.used_at));
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[lease.id])).rows[0].status,'ended');
  assert.equal(await slots(1),5);
  assert.equal((await client.query('SELECT status FROM bookings WHERE id=$1',[lease.booking_id])).rows[0].status,'completed');
  const unclaimed=await json(await request('/leases',{...body,roomId:2,tenantEmail:'second@example.test',numberOfOccupants:1}),201);const cancelledToken=mailToken();assert.equal(await slots(2),0);
  const noPhotos=await json(await request('/auth/tenant-invitations/preview',{token:cancelledToken},'POST',false),200);assert.deepEqual(noPhotos.leases[0].room_image_urls,[]);
  await json(await request(`/leases/${unclaimed.id}/invitation/cancel`,{confirmCancel:true}),200);assert.equal(await slots(2),1);
  await json(await request('/auth/tenant-invitations/preview',{token:cancelledToken},'POST',false),410);
  assert.equal((await client.query('SELECT status FROM leases WHERE id=$1',[unclaimed.id])).rows[0].status,'cancelled');assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count,0);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

test('a manual studio lease requires the current rental setup and reserves the entire room', async () => {
  const tenantEmail = 'studio-tenant@example.test';
  await client.query(`INSERT INTO pg_temp.users(full_name,email,password_hash,role)
    VALUES('Studio tenant',$1,'unused','tenant')`, [tenantEmail]);
  const { rows: [room] } = await client.query(`INSERT INTO pg_temp.rooms
    (boarding_house_id,room_number,room_type,status,capacity,whole_room_capacity,monthly_rate)
    VALUES(1,'Private studio','studio','available',1,5,8000) RETURNING id`);
  const terms = {roomId:room.id,tenantEmail,startDate:'2026-10-01',monthlyRate:8000,depositAmount:0,termsConfirmed:true};
  await json(await request('/leases',terms),409);
  const lease = await json(await request('/leases',{...terms,rentalMode:'entire_room'}),201);
  assert.equal(lease.whole_room_capacity,5);
  assert.equal(await slots(room.id),0);
  await json(await request('/leases',{...terms,rentalMode:'entire_room',tenantEmail:'second@example.test'}),409);
});

test('real PostgreSQL: same-day pending requests remain unchanged as manual leases consume available slots',async()=>{
  const tenants=(await client.query(`INSERT INTO pg_temp.users(full_name,email,password_hash,role)
    VALUES('Tenant A','capacity-a@example.test','unused','tenant'),('Tenant B','capacity-b@example.test','unused','tenant') RETURNING id,email`)).rows;
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'Shared capacity test','double','available',2,2000) RETURNING id")).rows[0];
  const pending=[];
  for(const tenant of tenants)pending.push((await client.query(`INSERT INTO pg_temp.bookings(booking_reference,room_id,tenant_id,move_in_date,number_of_occupants,monthly_rate,deposit_amount,status,notes)
    VALUES($1,$2,$3,'2026-10-01',1,2000,0,'pending','Keep the original request') RETURNING *`,['BK-PENDING-'+tenant.id,room.id,tenant.id])).rows[0]);
  const body={roomId:room.id,startDate:'2026-10-01',monthlyRate:2000,depositAmount:0,termsConfirmed:true};
  const first=await json(await request('/leases',{...body,tenantEmail:tenants[0].email}),201);
  assert.equal(first.status,'active');assert(!pending.some(record=>record.id===first.booking_id));assert.equal(await slots(room.id),1);
  // The other tenant's pending request on the same day also does not block the remaining slot.
  await json(await request('/leases',{...body,tenantEmail:tenants[1].email}),201);assert.equal(await slots(room.id),0);
  await json(await request('/leases',{...body,tenantEmail:tenants[0].email}),409);
  await json(await request(`/bookings/${pending[0].id}`,{status:'confirmed'},'PUT'),409);
  await json(await request('/bookings/owner-reviews',{confirmAction:true,status:'confirmed',bookings:pending.map(record=>({id:record.id,expectedStatus:'pending'}))}),409);
  const after=(await client.query('SELECT * FROM pg_temp.bookings WHERE id=ANY($1::integer[]) ORDER BY id',[pending.map(record=>record.id)])).rows;
  assert.deepEqual(after,pending);assert.equal((await client.query('SELECT COUNT(*)::integer AS count FROM pg_temp.leases WHERE room_id=$1',[room.id])).rows[0].count,2);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

test('real PostgreSQL: unlinked accepted bookings use only their own capacity and linked leases are not counted twice',async()=>{
  const tenants=(await client.query("SELECT id,email FROM pg_temp.users WHERE email IN ('capacity-a@example.test','capacity-b@example.test') ORDER BY email")).rows;
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate) VALUES(1,'Accepted reservation test','double','available',2,2000) RETURNING id")).rows[0];
  await client.query(`INSERT INTO pg_temp.bookings(booking_reference,room_id,tenant_id,move_in_date,number_of_occupants,monthly_rate,status)
    VALUES('BK-LEGACY-ACCEPTED',$1,$2,'2026-10-01',1,2000,'confirmed')`,[room.id,tenants[0].id]);
  const body={roomId:room.id,tenantEmail:tenants[1].email,startDate:'2026-10-01',monthlyRate:2000,depositAmount:0,termsConfirmed:true};
  await json(await request('/leases',body),201);
  const blocked=await json(await request('/leases',body),409);assert.match(blocked.message,/accepted reservations/);
  assert.equal((await client.query('SELECT COUNT(*)::integer AS count FROM pg_temp.leases WHERE room_id=$1',[room.id])).rows[0].count,1);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

test('real PostgreSQL: tenant deletion removes only confirmed final requests and protects every linked history row',async()=>{
  const tenant=(await client.query("INSERT INTO pg_temp.users(full_name,email,password_hash,role) VALUES('Delete test tenant','delete-test@example.test','unused','tenant') RETURNING id")).rows[0];
  const created=[];
  for(const [index,status] of ['cancelled','rejected','cancelled','cancelled'].entries())created.push((await client.query(`INSERT INTO pg_temp.bookings(booking_reference,room_id,tenant_id,move_in_date,number_of_occupants,monthly_rate,status)
    VALUES($1,1,$2,'2026-10-01',1,1500,$3) RETURNING id,status`,['DELETE-TEST-'+index,tenant.id,status])).rows[0]);
  await client.query("INSERT INTO pg_temp.payments(booking_id,amount,payment_for,payment_status) VALUES($1,1500,'rent','failed')",[created[2].id]);
  await client.query("INSERT INTO pg_temp.leases(booking_id,tenant_id,owner_id,room_id,start_date,monthly_rate,status) VALUES($1,$2,1,1,'2026-10-01',1500,'cancelled')",[created[3].id,tenant.id]);
  const remove=bookings=>fetch(url+'/bookings/mine/deletions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({sub:tenant.id,role:'tenant'},process.env.JWT_SECRET)}`},body:JSON.stringify({confirmDeletion:true,bookings:bookings.map(row=>({id:row.id,expectedStatus:row.status}))})});
  const beforeSlots=await slots(1);
  await json(await remove([created[0],created[2]]),409);
  await json(await remove([created[0],created[3]]),409);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.bookings WHERE id=ANY($1::integer[])',[created.map(row=>row.id)])).rows[0].count,4);
  await json(await remove(created.slice(0,2)),200);
  const left=(await client.query('SELECT id FROM pg_temp.bookings WHERE id=ANY($1::integer[]) ORDER BY id',[created.map(row=>row.id)])).rows;
  assert.deepEqual(left.map(row=>row.id),created.slice(2).map(row=>row.id));assert.equal(await slots(1),beforeSlots);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.payments WHERE booking_id=$1',[created[2].id])).rows[0].count,1);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.leases WHERE booking_id=$1',[created[3].id])).rows[0].count,1);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});
test('deposit months survive invitations and versioned edits without recording payments',async()=>{
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate,deposit_months) VALUES(1,'Deposit test','bedspace','available',3,2000,1) RETURNING id")).rows[0];
  const before=(await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count;
  const lease=await json(await request('/leases',{roomId:room.id,tenantEmail:'deposit-rule@example.test',startDate:'2026-10-14',monthlyRate:'2000',depositMonths:2,depositAmount:1,termsConfirmed:true}),201);
  assert.equal(lease.deposit_months,2);assert.equal(Number(lease.deposit_amount),4000);
  const preview=await json(await request('/auth/tenant-invitations/preview',{token:mailToken()},'POST',false),200);
  assert.equal(preview.deposit_months,2);assert.equal(Number(preview.deposit_amount),4000);assert.equal(preview.leases[0].deposit_months,2);
  // Registered tenants and invited tenants both use the same server-derived booking agreement.
  await client.query("UPDATE leases SET status='active' WHERE id=$1",[lease.id]);
  const records=await json(await fetch(url+'/leases',{headers:{Authorization:`Bearer ${jwt.sign({sub:1,role:'owner'},process.env.JWT_SECRET)}`}}),200);
  const record=records.find(row=>row.id===lease.id);
  const updated=await json(await request('/leases/'+lease.id,{confirmEdit:true,expectedVersion:record.edit_version,monthlyRate:2100,depositMonths:1,numberOfOccupants:1,endDate:null,notes:'Updated requirement'},'PUT'),200);
  assert.equal(updated.deposit_months,1);assert.equal(Number(updated.deposit_amount),2100);assert.notEqual(updated.edit_version,record.edit_version);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM payments')).rows[0].count,before);
  assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});
async function notificationLease(label){
  const room=(await client.query("INSERT INTO pg_temp.rooms(boarding_house_id,room_number,room_type,status,capacity,monthly_rate,deposit_months) VALUES(1,$1,'bedspace','available',2,1500,0) RETURNING id",[label])).rows[0];
  const added=await json(await request('/leases',{roomId:room.id,tenantEmail:label+'@example.test',startDate:'2026-10-14',monthlyRate:1500,depositMonths:0,termsConfirmed:true}),201);
  await client.query("UPDATE pg_temp.leases SET status='active' WHERE id=$1",[added.id]);
  const records=await json(await fetch(url+'/leases',{headers:{Authorization:`Bearer ${jwt.sign({sub:1,role:'owner'},process.env.JWT_SECRET)}`}}),200);
  return records.find(record=>record.id===added.id);
}
const leaseEditDraft=record=>({confirmEdit:true,expectedVersion:record.edit_version,monthlyRate:Number(record.monthly_rate),depositMonths:record.deposit_months,numberOfOccupants:record.number_of_occupants,endDate:record.end_date,notes:record.notes||'',rentDueTiming:record.rent_due_timing,rentDueDate:record.rent_due_date});
test('lease detail and contract-note changes notify only the tenant, once per saved edit even before their first notification poll',async()=>{
  const record=await notificationLease('Notify-lease'),body={...leaseEditDraft(record),monthlyRate:1800,notes:'Updated agreed lease terms'};
  const updated=await json(await request('/leases/'+record.id,body,'PUT'),200);
  const notifications=()=>client.query('SELECT * FROM pg_temp.account_notifications WHERE record_id=$1 AND kind=\'lease\' ORDER BY id',[record.id]);
  let rows=(await notifications()).rows;assert.equal(rows.length,1);assert.equal(Number(rows[0].recipient_id),Number(record.tenant_id));assert.deepEqual(rows[0].target,{type:'lease',recordId:record.id});assert.equal(rows[0].read_at,null);assert.match(rows[0].message,/monthly rent, lease notes/);assert.match(rows[0].message,/Notify-lease/);
  await json(await request('/leases/'+record.id,body,'PUT'),409);assert.equal((await notifications()).rows.length,1);
  await json(await request('/leases/'+record.id,{...body,expectedVersion:updated.edit_version},'PUT'),200);assert.equal((await notifications()).rows.length,1,'Unchanged saves must not create alerts');
  const restored=await json(await request('/leases/'+record.id,{...leaseEditDraft(record),expectedVersion:updated.edit_version},'PUT'),200);assert.equal(Number(restored.monthly_rate),1500);rows=(await notifications()).rows;assert.equal(rows.length,2);assert.notEqual(rows[0].event_key,rows[1].event_key);
  const rejected=await fetch(url+'/leases/'+record.id,{method:'PUT',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({sub:999,role:'owner'},process.env.JWT_SECRET)}`},body:JSON.stringify({...leaseEditDraft(restored),notes:'Not authorized'})});await json(rejected,404);assert.equal((await notifications()).rows.length,2);
});
test('a failed tenant notification rolls back the real lease and booking update together',async()=>{
  const record=await notificationLease('Atomic-notify');
  await client.query(`CREATE FUNCTION pg_temp.reject_lease_notification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Fixture notification failure'; END $$; CREATE TRIGGER fail_lease_notice BEFORE INSERT ON pg_temp.account_notifications FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_lease_notification()`);
  try{await json(await request('/leases/'+record.id,{...leaseEditDraft(record),monthlyRate:1900,notes:'Should roll back'},'PUT'),500);}
  finally{await client.query('DROP TRIGGER fail_lease_notice ON pg_temp.account_notifications; DROP FUNCTION pg_temp.reject_lease_notification()');}
  const saved=(await client.query('SELECT l.monthly_rate,b.notes FROM pg_temp.leases l JOIN pg_temp.bookings b ON b.id=l.booking_id WHERE l.id=$1',[record.id])).rows[0];assert.equal(Number(saved.monthly_rate),Number(record.monthly_rate));assert.equal(saved.notes,record.notes);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM pg_temp.account_notifications WHERE record_id=$1',[record.id])).rows[0].count,0);
  // The intentional failure above is not an application SQL regression.
  assert.equal(sqlErrors.pop()?.message,'Fixture notification failure');assert.equal(sqlErrors.length,0,JSON.stringify(sqlErrors));
});

test('deposit migration recognizes exact month amounts, preserves other agreements and is repeatable',async()=>{
  const isolated=await pool.connect();
  try{
    await isolated.query('BEGIN; SET LOCAL search_path=pg_temp,public; CREATE TEMP TABLE rooms(monthly_rate NUMERIC,security_deposit NUMERIC); CREATE TEMP TABLE bookings(monthly_rate NUMERIC,deposit_amount NUMERIC);');
    await isolated.query('INSERT INTO rooms VALUES(2000,0),(2000,2000),(2000,4000),(2000,500); INSERT INTO bookings VALUES(2000,0),(2000,2000),(2000,4000),(2000,500)');
    const migration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261031-zzzz-deposit-month-rules.sql'),'utf8');
    await isolated.query(migration);await isolated.query(migration);
    for(const table of ['rooms','bookings']){
      const amount=table==='rooms'?'security_deposit':'deposit_amount';
      const rows=(await isolated.query(`SELECT deposit_months,${amount} AS amount FROM ${table} ORDER BY ${amount}`)).rows;
      assert.deepEqual(rows.map(row=>row.deposit_months),[0,null,1,2]);assert.deepEqual(rows.map(row=>Number(row.amount)),[0,500,2000,4000]);
    }
  }finally{await isolated.query('ROLLBACK');isolated.release();}
});

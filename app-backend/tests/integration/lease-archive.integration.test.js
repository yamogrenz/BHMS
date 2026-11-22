const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../../src/config/environment');

test('lease archive, restore, isolation and immutable audit against PostgreSQL', {
  skip: !/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
}, async () => {
  // Run only in the disposable database provisioned by test:integration.
  const pool = require('../../src/config/database'), express = require('express');
  const client = await pool.connect(); let server, actor;
  try {
    const owner = (await client.query("INSERT INTO users(full_name,email,password_hash,role) VALUES('Archive owner','archive-owner@example.test','fixture','owner') RETURNING id")).rows[0];
    const tenant = (await client.query("INSERT INTO users(full_name,email,password_hash,role) VALUES('Archive tenant','archive-tenant@example.test','fixture','tenant') RETURNING id")).rows[0];
    const property = (await client.query("INSERT INTO boarding_houses(owner_id,name,address_line,barangay,status) VALUES($1,'Archive fixture','Fixture street','Estancia','approved') RETURNING id",[owner.id])).rows[0];
    const room = (await client.query("INSERT INTO rooms(boarding_house_id,room_number,room_type,monthly_rate,capacity,status) VALUES($1,'ARCHIVE','bedspace',1500,5,'available') RETURNING id",[property.id])).rows[0];
    const booking = (await client.query(`INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,monthly_rate,status)
      VALUES('ARCHIVE-FIXTURE',$1,$2,'2026-01-01','2026-02-01',1500,'completed') RETURNING id`,[room.id,tenant.id])).rows[0];
    const lease = (await client.query(`INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,status)
      VALUES($1,$2,$3,$4,'2026-01-01','2026-02-01',1500,'ended') RETURNING *`,[booking.id,tenant.id,owner.id,room.id])).rows[0];
    await client.query("INSERT INTO payments(booking_id,amount,payment_for,payment_method,payment_status,paid_at,rent_month) VALUES($1,1500,'rent','cash','paid',NOW(),'2026-01-01')",[booking.id]);
    // Endpoint authentication is supplied by this local fixture; access controls
    // and all SQL/transactions run unchanged. Real authentication has its own suite.
    const db={query:(...args)=>client.query(...args),connect:async()=>({query:(...args)=>client.query(...args),release(){}})};
    require.cache[require.resolve('../../src/shared/http-helpers')]={id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{db,isAdmin:user=>user.role==='admin'}};
    require.cache[require.resolve('../../src/shared/auth')]={id:require.resolve('../../src/shared/auth'),filename:require.resolve('../../src/shared/auth'),loaded:true,exports:{authenticateToken:(req,res,next)=>next()}};
    const app=express();app.use(express.json());app.use((req,res,next)=>{req.user=actor;next();});app.use('/leases',require('../../src/features/leases/leases.routes'));
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const url=`http://127.0.0.1:${server.address().port}/leases`;
    const request=async(path='',method='GET',body)=>{const response=await fetch(url+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};};
    const snapshots=async()=>({lease:(await client.query('SELECT * FROM leases WHERE id=$1',[lease.id])).rows,booking:(await client.query('SELECT * FROM bookings WHERE id=$1',[booking.id])).rows,payments:(await client.query('SELECT * FROM payments WHERE booking_id=$1',[booking.id])).rows,room:(await client.query('SELECT * FROM rooms WHERE id=$1',[room.id])).rows});
    actor={role:'tenant',sub:tenant.id};const tenantBefore=(await request()).body;const before=await snapshots();
    const tenantRevisions=(await client.query('SELECT * FROM dashboard_revisions WHERE user_id=$1 ORDER BY topic',[tenant.id])).rows;
    actor={role:'owner',sub:owner.id};
    let result=await request(`/${lease.id}/archive`,'POST',{confirmed:true,ownerId:999});assert.equal(result.status,200,JSON.stringify(result.body));assert(result.body.owner_archived_at);
    const stamp=result.body.owner_archived_at;
    const listed=(await request()).body.find(row=>row.id===lease.id);assert(listed.owner_archived_at);assert.equal(listed.owner_lifecycle_history[0].action,'archived');
    assert.equal(String(listed.owner_lifecycle_history[0].actor_id),String(owner.id));
    result=await request(`/${lease.id}/archive`,'POST',{confirmed:true});assert.equal(result.body.owner_archived_at,stamp);
    assert.equal((await client.query('SELECT * FROM lease_lifecycle_events WHERE lease_id=$1',[lease.id])).rowCount,1);
    assert.deepEqual(await snapshots(),before);
    actor={role:'tenant',sub:tenant.id};assert.deepEqual((await request()).body,tenantBefore);
    assert.deepEqual((await client.query('SELECT * FROM dashboard_revisions WHERE user_id=$1 ORDER BY topic',[tenant.id])).rows,tenantRevisions);
    assert.equal((await request(`/${lease.id}/restore`,'POST',{confirmed:true})).status,403);
    actor={role:'owner',sub:999999};assert.equal((await request(`/${lease.id}/restore`,'POST',{confirmed:true})).status,404);
    actor={role:'owner',sub:owner.id};result=await request(`/${lease.id}/restore`,'POST',{confirmed:true});assert.equal(result.status,200);assert.equal(result.body.owner_archived_at,null);
    assert.deepEqual(await snapshots(),before);
    assert.deepEqual((await client.query('SELECT action FROM lease_lifecycle_events WHERE lease_id=$1 ORDER BY id',[lease.id])).rows.map(row=>row.action),['archived','restored']);
    await assert.rejects(client.query("UPDATE lease_lifecycle_events SET action='deleted' WHERE lease_id=$1",[lease.id]),error=>error.code==='23514');
    await assert.rejects(client.query('DELETE FROM lease_lifecycle_events WHERE lease_id=$1',[lease.id]),error=>error.code==='23514');
    const review={confirmDeletion:true,recordKind:'test',reason:'Mistaken fixture agreement',retentionReviewReference:'INTEGRATION-REVIEW',noContractOrDispute:true};
    assert.equal((await request(`/${lease.id}`,'DELETE',review)).status,403);
    actor={role:'admin',sub:owner.id};assert.equal((await request(`/${lease.id}`,'DELETE',review)).status,409);assert.deepEqual(await snapshots(),before);
    const emptyBooking=(await client.query(`INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,move_out_date,monthly_rate,status)
      VALUES('ARCHIVE-EMPTY',$1,$2,'2026-01-01','2026-02-01',0,'completed') RETURNING id`,[room.id,tenant.id])).rows[0];
    const emptyLease=(await client.query(`INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,status)
      VALUES($1,$2,$3,$4,'2026-01-01','2026-02-01',0,'ended') RETURNING id`,[emptyBooking.id,tenant.id,owner.id,room.id])).rows[0];
    actor={role:'owner',sub:owner.id};assert.equal((await request(`/${emptyLease.id}/archive`,'POST',{confirmed:true})).status,200);
    actor={role:'admin',sub:owner.id};result=await request(`/${emptyLease.id}`,'DELETE',review);assert.equal(result.status,200,JSON.stringify(result.body));
    assert.equal((await client.query('SELECT * FROM bookings WHERE id=$1',[emptyBooking.id])).rowCount,1);
    assert.equal((await client.query('SELECT * FROM owner_lease_archives WHERE lease_id=$1',[emptyLease.id])).rowCount,0);
    const events=(await client.query('SELECT action,actor_id,review_reference FROM lease_lifecycle_events WHERE lease_id=$1 ORDER BY id',[emptyLease.id])).rows;
    assert.deepEqual(events.map(row=>row.action),['archived','deleted']);assert.equal(events[1].review_reference,review.retentionReviewReference);
  } finally {if(server)await new Promise(resolve=>server.close(resolve));client.release();await pool.end();}
});

process.env.KALIRENT_DATABASE_ADMIN='1';
const {test,before,beforeEach,after}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),express=require('express'),jwt=require('jsonwebtoken');
const pool=require('../../src/config/database'),schema='kalirent_owner_property_'+randomUUID().replaceAll('-','');
const oldSecret=process.env.JWT_SECRET;let server,origin;
async function connect(){const client=await pool.connect();await client.query(`SET search_path=${schema}`);return client;}
async function query(sql,values){const client=await connect();try{return await client.query(sql,values);}finally{client.release();}}
before(async()=>{
 assert(/^kalirent_owner_property_[a-f0-9]{32}$/.test(schema));await pool.query(`CREATE SCHEMA ${schema}`);
 await query(`CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT NOT NULL,name TEXT,status TEXT,owner_deactivated BOOLEAN NOT NULL DEFAULT FALSE,owner_deactivated_at TIMESTAMPTZ,updated_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id) ON DELETE CASCADE);
 CREATE TABLE bookings(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT);
 CREATE TABLE leases(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT);
 CREATE TABLE visit_requests(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id) ON DELETE CASCADE);
 CREATE TABLE payments(id BIGINT PRIMARY KEY,booking_id BIGINT REFERENCES bookings(id) ON DELETE RESTRICT);
 CREATE TABLE payment_gateway_attempts(id BIGINT PRIMARY KEY,payment_id BIGINT REFERENCES payments(id));
 CREATE TABLE property_permit_events(id BIGINT PRIMARY KEY,property_id BIGINT REFERENCES boarding_houses(id) ON DELETE RESTRICT);
 CREATE TABLE property_permit_submissions(id BIGINT PRIMARY KEY,property_id BIGINT REFERENCES boarding_houses(id) ON DELETE RESTRICT);
 CREATE TABLE maintenance_requests(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT);
 CREATE TABLE room_utility_bills(id BIGINT PRIMARY KEY,room_id BIGINT REFERENCES rooms(id) ON DELETE RESTRICT);`);
 require.cache[require.resolve('../../src/shared/http-helpers')]={id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{db:{query,connect}}};
 process.env.JWT_SECRET='owner-property-integration-only';const lifecycle=require('../../src/features/properties/owner-property-lifecycle')({query,connect});
 const app=express();app.use(express.json());app.use('/owner',lifecycle.router);app.delete('/:id',require('../../src/shared/auth').authenticateToken,lifecycle.deleteProperty);
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});origin=`http://127.0.0.1:${server.address().port}`;
});
beforeEach(async()=>{await query('TRUNCATE boarding_houses CASCADE');await query("INSERT INTO boarding_houses(id,owner_id,name,status) VALUES(1,7,'Owner property','approved')");});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));assert(/^kalirent_owner_property_[a-f0-9]{32}$/.test(schema));await pool.query(`DROP SCHEMA ${schema} CASCADE`);await pool.end();if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;});
const request=(url,method='GET',body,sub=7)=>fetch(origin+url,{method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({sub,role:'owner'},process.env.JWT_SECRET)}`},...(body?{body:JSON.stringify(body)}:{})});
const deletion={confirmDeletion:true,expectedStatus:'approved',expectedOwnerDeactivated:false};
test('a cascading room FK cannot bypass owner property deletion protection',async()=>{await query('INSERT INTO rooms VALUES(10,1)');const check=await request('/owner/1/deletion-check');assert.equal((await check.json()).canDelete,false);assert.equal((await request('/1','DELETE',deletion)).status,409);assert.equal((await query('SELECT * FROM rooms')).rowCount,1);assert.equal((await query('SELECT * FROM boarding_houses')).rowCount,1);});
test('deactivation preserves room, booking and payment rows while hiding discovery',async()=>{
 await query('INSERT INTO rooms VALUES(10,1);INSERT INTO bookings VALUES(20,10);INSERT INTO payments VALUES(30,20)');
 const res=await request('/owner/1/availability','POST',{active:false,expectedStatus:'approved',expectedOwnerDeactivated:false,confirmChange:true});assert.equal(res.status,200);assert.equal((await res.json()).status,'approved');
 const {listedSql,eligibleSql}=require('../../src/features/properties/permit-compliance');
 assert.equal((await query(`SELECT * FROM boarding_houses bh WHERE bh.status='approved' AND ${listedSql()}`)).rowCount,0);
 assert.equal((await query(`SELECT * FROM boarding_houses bh WHERE ${eligibleSql()}`)).rowCount,1,'existing reservation/payment permit checks remain usable');
 for(const table of ['rooms','bookings','payments'])assert.equal((await query('SELECT * FROM '+table)).rowCount,1);
 assert.equal((await request('/owner/1/availability','POST',{active:true,expectedStatus:'approved',expectedOwnerDeactivated:true,confirmChange:true})).status,200);
 assert.equal((await query(`SELECT * FROM boarding_houses bh WHERE ${listedSql()}`)).rowCount,1);
});
test('permit history blocks an otherwise empty property',async()=>{await query('INSERT INTO property_permit_events VALUES(1,1)');assert.equal((await request('/1','DELETE',deletion)).status,409);assert.equal((await query('SELECT * FROM property_permit_events')).rowCount,1);});
test('checks rooms again after waiting for a concurrent transaction on the parent',async()=>{
 const client=await connect();try{await client.query('BEGIN');await client.query('SELECT id FROM boarding_houses WHERE id=1 FOR UPDATE');const response=request('/1','DELETE',deletion);await new Promise(resolve=>setTimeout(resolve,30));await client.query('INSERT INTO rooms VALUES(10,1)');await client.query('COMMIT');assert.equal((await response).status,409);assert.equal((await query('SELECT * FROM rooms')).rowCount,1);}finally{await client.query('ROLLBACK');client.release();}
});
test('only an empty property with no history can be deleted',async()=>{assert.equal((await request('/1','DELETE',deletion,8)).status,404);assert.equal((await request('/1','DELETE',deletion)).status,204);assert.equal((await query('SELECT * FROM boarding_houses')).rowCount,0);});

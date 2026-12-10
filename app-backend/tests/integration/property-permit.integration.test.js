const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const express=require('express');
const jwt=require('jsonwebtoken');
const pool=require('../../src/config/database');
let client,server,origin,failImages=false;
const oldSecret=process.env.JWT_SECRET;
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
const details={issuedDate:'2026-01-05',expiryDate:'2026-12-31',permitNumber:'BP-2026-123',plateNumber:'0042',permitYear:2026,classification:'NEW'};
const body={name:'Permit test property',addressLine:'Test street',barangay:'Estancia',email:'owner@example.test',contactNumber:'09123456789',propertyImages:[photo],permitImages:[photo],permitDetails:details};
before(async()=>{
  client=await pool.connect();await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY, full_name TEXT,email TEXT,phone_number TEXT,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGSERIAL PRIMARY KEY,owner_id BIGINT,name TEXT,description TEXT,address_line TEXT,barangay TEXT,municipality TEXT,province TEXT,latitude NUMERIC,longitude NUMERIC,contact_number TEXT,email TEXT,rules TEXT,permit_images JSONB,status TEXT DEFAULT 'pending',created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TEMP TABLE images(id BIGSERIAL PRIMARY KEY,owner_id BIGINT,property_id BIGINT,image_type TEXT,file_url TEXT,original_name TEXT,mime_type TEXT);
    CREATE TEMP TABLE rooms(id BIGINT,boarding_house_id BIGINT,status TEXT,monthly_rate NUMERIC);
    CREATE TEMP TABLE bookings(id BIGINT,room_id BIGINT,status TEXT);
    INSERT INTO users VALUES(7,'Owner','owner@example.test',NULL,NULL),(8,'Other Owner','other@example.test',NULL,NULL);`);
  const migration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261108-property-mayors-permit.sql'),'utf8');
  await client.query(migration);await client.query(migration);
  const photoMigration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261108-z-property-listing-photos.sql'),'utf8');
  await client.query(photoMigration);await client.query(photoMigration);
  const query=(sql,values)=>{if(failImages&&sql.includes('INSERT INTO images'))throw Error('Simulated metadata failure');return client.query(sql,values);};
  const db={query,connect:async()=>({query,release(){}})};
  const modulePath=require.resolve('../../src/config/database');require.cache[modulePath]={id:modulePath,filename:modulePath,loaded:true,exports:db};
  process.env.JWT_SECRET='permit-integration-test-only';
  const app=express();app.use(express.json({limit:'10mb'}));app.use('/properties',require('../../src/features/properties/boarding-houses.routes'));
  server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});origin='http://127.0.0.1:'+server.address().port;
});
after(async()=>{if(server)await new Promise(r=>server.close(r));client?.release();await pool.end();if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;});
function request(url,method='GET',data,role='owner',sub=7){return fetch(origin+url,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({sub,role},process.env.JWT_SECRET)},...(data?{body:JSON.stringify(data)}:{})});}
test('creates one pending property with the complete permit and supporting image',async()=>{
  const response=await request('/properties','POST',body);assert.equal(response.status,201);const saved=await response.json();assert.deepEqual(saved.permit_details,details);assert.equal(saved.status,'pending');assert.equal(saved.owner_id,'7');
  const own=await(await request('/properties/mine')).json();assert.deepEqual(own[0].permit_details,details);
  const admin=await(await request('/properties/manage','GET',undefined,'admin')).json();assert.deepEqual(admin[0].permit_details,details);
  assert.equal((await client.query('SELECT COUNT(*)::int AS n FROM images WHERE property_id=$1',[saved.id])).rows[0].n,2);
  await client.query("UPDATE boarding_houses SET status='approved' WHERE id=$1",[saved.id]);
  const publicResult=await(await fetch(origin+'/properties/'+saved.id)).json();assert.equal(publicResult.permit_details,undefined);assert.equal(publicResult.permit_images,undefined);assert.deepEqual(publicResult.property_images,[photo]);
});
test('rejects incomplete or invalid permit submissions without creating a record',async()=>{
  for(const change of [{propertyImages:[]},{propertyImages:["/uploads/foreign.jpg"]},{permitDetails:null},{permitDetails:{...details,plateNumber:''}},{permitDetails:{...details,expiryDate:'2025-12-31'}},{permitImages:[]}])assert.equal((await request('/properties','POST',{...body,...change})).status,400);
  assert.equal((await client.query('SELECT COUNT(*)::int AS n FROM boarding_houses')).rows[0].n,1);
});
test('rolls back the property if the permit image metadata cannot be saved',async()=>{
  failImages=true;try{assert.equal((await request('/properties','POST',body)).status,500);}finally{failImages=false;}
  assert.equal((await client.query('SELECT COUNT(*)::int AS n FROM boarding_houses')).rows[0].n,1);
});
test('tenants cannot create properties',async()=>assert.equal((await request('/properties','POST',body,'tenant')).status,403));


test('keeps property listing photos and private permit metadata separate',async()=>{
  const rows=(await client.query('SELECT image_type,original_name FROM images ORDER BY id')).rows;
  assert(rows.some(r=>r.image_type==='permit'&&r.original_name==='property-permit'));
  assert(rows.some(r=>r.image_type==='property'&&r.original_name==='property-photo'));
});
test('saves incomplete drafts without publishing a property, isolates owners and removes drafts',async()=>{
  const draft={property:{name:'Draft house'},permit:{},propertyPhotos:[],permitPhotos:[],step:1};
  assert.equal((await request('/properties/draft','PUT',draft)).status,200);
  const saved=await(await request('/properties/draft')).json();assert.equal(saved.payload.property.name,'Draft house');
  assert.deepEqual(saved.payload.propertyPhotos,[]);
  assert.equal(await(await request('/properties/draft','GET',undefined,'owner',8)).json(),null);
  assert.equal((await client.query('SELECT COUNT(*)::int AS n FROM boarding_houses')).rows[0].n,1);
  assert.equal((await request('/properties/draft','DELETE')).status,204);
  assert.equal(await(await request('/properties/draft')).json(),null);
});
test('blocks tenants from loading and saving property drafts',async()=>{
  assert.equal((await request('/properties/draft','GET',undefined,'tenant')).status,403);
  assert.equal((await request('/properties/draft','PUT',{property:{}},'tenant')).status,403);
});
test('does not accept arbitrary external images in drafts',async()=>{
  assert.equal((await request('/properties/draft','PUT',{propertyPhotos:['https://example.test/photo.jpg']})).status,400);
});
test('editing listing photos does not remove or expose permit images',async()=>{
  const id=(await client.query('SELECT id FROM boarding_houses LIMIT 1')).rows[0].id;
  const response=await request('/properties/'+id,'PUT',{propertyImages:[photo]});assert.equal(response.status,200);
  const result=await response.json();assert.deepEqual(result.permit_images,[photo]);assert.deepEqual(result.property_images,[photo]);
  assert.equal((await client.query("SELECT COUNT(*)::int AS n FROM images WHERE image_type='permit'")).rows[0].n,1);
});

test('creates a pending property without a permit and requires admin approval before public access', async () => {
  await client.query(`ALTER TABLE boarding_houses
    ADD COLUMN permit_workflow_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN permit_verified_year INTEGER,
    ADD COLUMN rejection_reason TEXT,
    ADD COLUMN review_revision INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN updated_at TIMESTAMPTZ DEFAULT NOW()`);
  const { permitImages, permitDetails, ...listing } = body;
  const response = await request('/properties', 'POST', {
    ...listing, status: 'approved', permit_workflow_enabled: false,
  });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.status, 'pending');
  assert.equal(saved.permit_workflow_enabled, true);
  assert.equal(saved.permit_details, null);
  assert.deepEqual(saved.permit_images, []);
  assert.deepEqual(saved.property_images, [photo]);
  assert.deepEqual((await client.query('SELECT image_type FROM images WHERE property_id=$1', [saved.id])).rows, [
    { image_type: 'property' },
  ]);
  assert.equal((await fetch(origin + '/properties/' + saved.id)).status, 404);
  const approval = await request('/properties/manage/' + saved.id + '/status', 'POST', {
    status: 'approved', expectedStatus: 'pending', confirmChange: true,
  }, 'admin');
  assert.equal(approval.status, 200);
  assert.equal((await approval.json()).permit_verified_year, null);
  assert.equal((await fetch(origin + '/properties/' + saved.id)).status, 200);
});

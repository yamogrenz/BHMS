const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const pool = require('../../src/config/database');
let client, server, origin, fail = false;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,name TEXT,description TEXT,address_line TEXT,
      barangay TEXT,municipality TEXT,province TEXT,rules TEXT,property_images JSONB,status TEXT,
      permit_images JSONB,permit_details JSONB,owner_id BIGINT,email TEXT,contact_number TEXT);
    CREATE TEMP TABLE amenities(id BIGINT PRIMARY KEY,name TEXT);
    CREATE TEMP TABLE boarding_house_amenities(boarding_house_id BIGINT,amenity_id BIGINT);
    INSERT INTO boarding_houses VALUES
      (1,'Garden','Sunny boarding house','1 Road','Estancia','Kalibo','Aklan','Quiet at night','["/uploads/property/public.webp"]','approved','["secret-permit"]','{"permitNumber":"private"}',8,'private@example.test','private'),
      (2,'Garden',NULL,'2 Road','Andagao','Kalibo','Aklan',NULL,'[]','approved','["secret-permit"]','{}',9,'private@example.test','private'),
      (3,'Pending',NULL,NULL,NULL,NULL,NULL,NULL,'["pending-photo"]','pending','[]','{}',9,NULL,NULL),
      (4,'Inactive',NULL,NULL,NULL,NULL,NULL,NULL,'["inactive-photo"]','suspended','[]','{}',9,NULL,NULL);
    INSERT INTO amenities VALUES(1,'Wi-Fi'),(2,'Kitchen');
    INSERT INTO boarding_house_amenities VALUES(1,1),(1,2);`);
  const app = express();
  app.use('/properties', require('../../src/features/properties/public-discovery.routes')({query:(...args) => {
    if (fail) throw Error('sensitive database diagnostic');
    return client.query(...args);
  }}));
  server = await new Promise(resolve => { const s=app.listen(0,'127.0.0.1',()=>resolve(s)); });
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (client) { await client.query('RESET search_path'); client.release(); }
  await pool.end();
});
test('public discovery exposes approved properties and facilities without private fields',async () => {
  const response=await fetch(origin+'/properties/discover'); assert.equal(response.status,200);
  const rows=await response.json(); assert.deepEqual(rows.map(p=>Number(p.id)),[1,2]);
  assert.deepEqual(rows[0].amenities,['Kitchen','Wi-Fi']); assert.deepEqual(rows[1].amenities,[]);
  assert.deepEqual(rows[0].property_images,['/uploads/property/public.webp']);
  for (const property of rows) for (const field of ['permit_images','permit_details','owner_id','email','contact_number']) assert.equal(Object.hasOwn(property,field),false,field);
});
test('properties with duplicate names retain distinct IDs, and withdrawn approval removes a listing',async () => {
  await client.query("UPDATE boarding_houses SET status='pending' WHERE id=2");
  try { const rows=await(await fetch(origin+'/properties/discover')).json(); assert.deepEqual(rows.map(p=>Number(p.id)),[1]); }
  finally { await client.query("UPDATE boarding_houses SET status='approved' WHERE id=2"); }
});
test('discovery failures return a safe recoverable error',async () => {
  fail=true;
  try { const response=await fetch(origin+'/properties/discover'); assert.equal(response.status,503); assert.doesNotMatch(JSON.stringify(await response.json()),/sensitive|database/); }
  finally { fail=false; }
});

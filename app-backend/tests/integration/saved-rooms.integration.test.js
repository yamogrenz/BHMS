const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const fixture = require('../helpers/auth-fixture');
const pool = require('../../src/config/database');
let client, server, origin;
before(async () => {
  process.env.JWT_SECRET = 'saved-rooms-integration-only';
  client = await pool.connect();
  await client.query('SET search_path=pg_temp');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY, role TEXT, is_active BOOLEAN DEFAULT TRUE, account_status TEXT DEFAULT 'active', owner_verification_status TEXT DEFAULT 'approved',public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,status TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT REFERENCES boarding_houses(id),status TEXT);
    INSERT INTO users(id,role) VALUES(1,'tenant'),(2,'tenant'),(3,'owner'),(4,'admin');
    INSERT INTO boarding_houses VALUES(1,'approved'),(2,'pending');
    INSERT INTO rooms VALUES(11,1,'available'),(12,1,'occupied'),(13,2,'available'),(14,1,'maintenance');`);
  const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations/20261110-tenant-saved-rooms.sql'), 'utf8').replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS');
  await client.query(sql);await client.query(sql);
  await fixture.install(client);await fixture.seed(client);
  const db = {query: (...args) => client.query(...args)};
  const app = express();app.use(express.json());
  app.use(require('../../src/shared/session-validation').sessionValidation(db));
  app.use('/api/rooms', require('../../src/features/rooms/saved-rooms.routes')(db));
  server = await new Promise(resolve => {const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {if(server)await new Promise(resolve=>server.close(resolve));client?.release();await pool.end();});
async function request(endpoint, method='GET', id=1, role='tenant', body) {
  return fetch(origin+'/api/rooms'+endpoint,{method,headers:{'Content-Type':'application/json',...(id?{Authorization:'Bearer '+fixture.token({sub:id,role,ver:0})}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
test('saved rooms are persistent, idempotent, tenant-only and isolated by account', async () => {
  for(const method of ['PUT','PUT'])assert.equal((await request('/11/saved',method,1,'tenant',{tenantId:2})).status,200);
  assert.deepEqual(await (await request('/saved')).json(),{roomIds:[11]});
  assert.deepEqual(await (await request('/saved','GET',2)).json(),{roomIds:[]});
  assert.equal((await request('/11/saved','DELETE',2)).status,200);
  assert.deepEqual(await (await request('/saved')).json(),{roomIds:[11]});
  assert.equal((await request('/saved','GET',0)).status,401);
  for(const [id,role] of [[3,'owner'],[4,'admin']])for(const [url,method] of [['/saved','GET'],['/11/saved','PUT'],['/11/saved','DELETE']])assert.equal((await request(url,method,id,role)).status,403);
  assert.equal((await request('/11/saved','DELETE')).status,200);
  assert.equal((await request('/11/saved','DELETE')).status,200);
  assert.deepEqual(await (await request('/saved')).json(),{roomIds:[]});
});
test('full rooms may be saved, private/unlisted rooms cannot, and IDs are validated', async () => {
  assert.equal((await request('/12/saved','PUT')).status,200);
  for(const id of [13,14,999])assert.equal((await request('/'+id+'/saved','PUT')).status,404);
  for(const id of ['-1','11bad','0','9007199254740992'])for(const method of ['PUT','DELETE'])assert.equal((await request('/'+id+'/saved',method)).status,400);
  await client.query('DELETE FROM rooms WHERE id=12');
  assert.deepEqual(await (await request('/saved')).json(),{roomIds:[]});
  await request('/11/saved','PUT',2);
  await client.query('DELETE FROM users WHERE id=2');
  assert.equal((await client.query('SELECT 1 FROM tenant_saved_rooms WHERE tenant_id=2')).rowCount,0);
});

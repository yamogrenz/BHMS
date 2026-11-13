process.env.KALIRENT_DATABASE_ADMIN='1';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const pool=require('../../src/config/database');
const schema='kalirent_references_test_'+randomUUID().replaceAll('-','');
let client;
const tables={payments:'PAY',leases:'LSE',maintenance_requests:'MNT',support_tickets:'SUP',boarding_houses:'PRP',rooms:'ROM',visit_requests:'VIS'};
before(async()=>{
  assert(/^kalirent_references_test_[a-f0-9]{32}$/.test(schema));
  client=await pool.connect();await client.query(`CREATE SCHEMA ${schema};SET search_path=${schema}`);
  for(const table of Object.keys(tables))await client.query(`CREATE TABLE ${table}(id BIGSERIAL PRIMARY KEY,name TEXT,related_type TEXT,related_id BIGINT,related_label TEXT);INSERT INTO ${table}(name) VALUES('Original record')`);
  await client.query(`CREATE TABLE account_notifications(id BIGSERIAL PRIMARY KEY,kind TEXT,record_id BIGINT,message TEXT);
    UPDATE support_tickets SET related_type='payment',related_id=1,related_label='Payment #1 · Room 101' WHERE id=1;
    INSERT INTO support_tickets(name,related_type,related_id,related_label) VALUES('Lease question','lease',1,'Lease #1 · Room 102');
    INSERT INTO account_notifications(kind,record_id,message) VALUES('support',1,'SUP-000001: New reply');`);
  await client.query(fs.readFileSync('database/migrations/20261113-z-public-record-references.sql','utf8'));
});
after(async()=>{if(client){if(/^kalirent_references_test_[a-f0-9]{32}$/.test(schema))await client.query(`DROP SCHEMA ${schema} CASCADE`);client.release();}await pool.end();});
for(const [table,prefix] of Object.entries(tables))test(table+' receives unique immutable random references without changing IDs',async()=>{
  const original=(await client.query(`SELECT * FROM ${table} WHERE id=1`)).rows[0];
  assert.equal(Number(original.id),1);assert.equal(original.name,'Original record');assert.match(original.public_reference,new RegExp('^'+prefix+'-[A-F0-9]{24}$'));
  const rows=(await client.query(`INSERT INTO ${table}(name) SELECT 'New record' FROM generate_series(1,150) RETURNING id,public_reference`)).rows;
  assert.equal(new Set(rows.map(r=>r.public_reference)).size,150);assert(rows.every(r=>r.public_reference!==original.public_reference));
  await client.query(`UPDATE ${table} SET name='Edited name' WHERE id=1`);
  assert.equal((await client.query(`SELECT public_reference FROM ${table} WHERE id=1`)).rows[0].public_reference,original.public_reference);
  await assert.rejects(client.query(`UPDATE ${table} SET public_reference=new_record_reference($1) WHERE id=1`,[prefix]),/cannot be changed/);
  await assert.rejects(client.query(`INSERT INTO ${table}(public_reference) VALUES($1)`,[original.public_reference]),e=>e.code==='23505');
});
test('saved support links and notifications use the new public references',async()=>{
  const links=(await client.query('SELECT * FROM support_tickets WHERE id IN (1,2) ORDER BY id')).rows;
  assert.match(links[0].related_label,/^PAY-[A-F0-9]{24} · Room 101$/);assert.match(links[1].related_label,/^LSE-[A-F0-9]{24} · Room 102$/);
  assert.match((await client.query('SELECT message FROM account_notifications WHERE id=1')).rows[0].message,/^SUP-[A-F0-9]{24}: New reply$/);
});
test('database internal references remain ordinary numeric identifiers',async()=>{
  const payment=(await client.query('SELECT id,public_reference FROM payments WHERE id=1')).rows[0];
  assert.equal(Number(payment.id),1);assert.notEqual(payment.public_reference,'1');
  assert.equal((await client.query('SELECT related_id FROM support_tickets WHERE id=1')).rows[0].related_id,'1');
});

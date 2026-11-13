const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const pool = require('../../src/config/database');
let client;
const migration = fs
  .readFileSync(
    path.join(__dirname, '../../database/migrations/platform-linked-payments.sql'),
    'utf8',
  )
  .replace(
    'CREATE TABLE IF NOT EXISTS owner_linked_payment_accounts',
    'CREATE TEMP TABLE IF NOT EXISTS owner_linked_payment_accounts',
  );
before(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query('SET LOCAL search_path=pg_temp,public');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE payment_gateway_attempts(id UUID PRIMARY KEY,owner_id BIGINT);
    INSERT INTO users VALUES(7),(8);
    INSERT INTO payment_gateway_attempts VALUES('00000000-0000-4000-8000-000000000001',7);`);
  await client.query(migration);
});
after(async () => {
  if (client) {
    await client.query('ROLLBACK');
    client.release();
  }
  await pool.end();
});
test('linked payment migration replays while preserving historical attempt identity and null recipient', async () => {
  await client.query(migration);
  const record = (await client.query('SELECT * FROM payment_gateway_attempts')).rows[0];
  assert.equal(record.id, '00000000-0000-4000-8000-000000000001');
  assert.equal(Number(record.owner_id), 7);
  assert.equal(record.linked_account_id, null);
  assert.equal(record.parent_account_id, null);
});
test('one child wallet cannot be assigned to two owners in the same parent and mode', async () => {
  await client.query(
    "INSERT INTO owner_linked_payment_accounts(owner_id,livemode,parent_account_id,invitation_email,linked_account_id) VALUES(7,TRUE,'org_parent123','first@example.test','org_child123')",
  );
  await client.query('SAVEPOINT duplicate_check');
  await assert.rejects(
    client.query(
      "INSERT INTO owner_linked_payment_accounts(owner_id,livemode,parent_account_id,invitation_email,linked_account_id) VALUES(8,TRUE,'org_parent123','second@example.test','org_child123')",
    ),
    { code: '23505' },
  );
  await client.query('ROLLBACK TO SAVEPOINT duplicate_check');
  await client.query(
    "INSERT INTO owner_linked_payment_accounts(owner_id,livemode,parent_account_id,invitation_email,linked_account_id) VALUES(8,FALSE,'org_parent123','second@example.test','org_child123')",
  );
});
test('linked account history prevents deleting its owner', async () => {
  await client.query('SAVEPOINT deletion_check');
  await assert.rejects(client.query('DELETE FROM users WHERE id=7'), (error) =>
    ['23503', '23001'].includes(error.code),
  );
  await client.query('ROLLBACK TO SAVEPOINT deletion_check');
});

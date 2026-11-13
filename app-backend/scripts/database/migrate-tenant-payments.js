process.env.KALIRENT_DATABASE_ADMIN='1';
const fs = require('fs');
const path = require('path');
const { migrationsDirectory } = require('../../src/config/paths');
const db = require('../../src/config/database');

async function migrate() {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    await client.query(fs.readFileSync(path.join(migrationsDirectory, 'tenant-gcash-payments.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(migrationsDirectory, 'owner-gcash-gateway.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(migrationsDirectory, 'owner-payment-accounts.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(migrationsDirectory, 'platform-linked-payments.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(migrationsDirectory, 'monthly-rent-approval.sql'), 'utf8'));
    await client.query('COMMIT');
    console.log('Tenant GCash payment and per-owner gateway schemas are ready.');
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Payment migration failed:', error.message);
    process.exitCode = 1;
  } finally {
    client?.release();
    await db.end();
  }
}
migrate();

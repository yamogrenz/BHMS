const fs = require('fs');
const path = require('path');
const db = require('./db');

async function migrate() {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    await client.query(fs.readFileSync(path.join(__dirname, 'migrations/tenant-gcash-payments.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, 'migrations/owner-gcash-gateway.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, 'migrations/owner-payment-accounts.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, 'migrations/monthly-rent-approval.sql'), 'utf8'));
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

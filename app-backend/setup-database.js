const fs = require('fs');
const path = require('path');
const db = require('./db');

async function setupDatabase() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

  try {
    await db.query('BEGIN');
    await db.query(schema);
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'messaging.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'tenant-gcash-payments.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'owner-gcash-gateway.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'owner-payment-accounts.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'monthly-rent-approval.sql'), 'utf8'));
    // This migration owns its transaction, so execute its statements inside this setup transaction.
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'tenant-lease-invitations.sql'), 'utf8').replace(/^BEGIN;|^COMMIT;/gm, ''));
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations', 'room-availability-waitlist.sql'), 'utf8'));
    await db.query('COMMIT');
    console.log('Boarding house tables were created successfully.');
  } catch (error) {
    await db.query('ROLLBACK');
    console.error('Database setup failed:', error.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

setupDatabase();

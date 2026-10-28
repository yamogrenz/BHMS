const fs = require('fs');
const path = require('path');
const { schemaFile, migrationsDirectory } = require('../../src/config/paths');
const db = require('../../src/config/database');

async function setupDatabase() {
  const schema = fs.readFileSync(schemaFile, 'utf8');

  try {
    await db.query('BEGIN');
    await db.query(schema);
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'messaging.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'tenant-gcash-payments.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'owner-gcash-gateway.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'owner-payment-accounts.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'platform-linked-payments.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'monthly-rent-approval.sql'), 'utf8'));
    // This migration owns its transaction, so execute its statements inside this setup transaction.
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'tenant-lease-invitations.sql'), 'utf8').replace(/^BEGIN;|^COMMIT;/gm, ''));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'room-availability-waitlist.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'maintenance-requests.sql'), 'utf8'));
    await db.query(fs.readFileSync(path.join(migrationsDirectory, 'maintenance-request-photos.sql'), 'utf8'));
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

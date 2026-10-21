const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');

async function migrate() {
  try {
    await db.query(fs.readFileSync(path.join(__dirname, 'migrations/payment-notifications.sql'), 'utf8'));
    console.log('Payment submitter tracking added. Existing records were preserved.');
  } catch (error) {
    console.error('Payment notification migration failed:', error.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
migrate();

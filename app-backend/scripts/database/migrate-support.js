process.env.KALIRENT_DATABASE_ADMIN='1';
require('../../src/config/environment');
const db = require('../../src/config/database');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      fs.readFileSync(
        path.join(__dirname, '../../database/migrations/20261106-customer-support.sql'),
        'utf8',
      ),
    );
    await client.query('COMMIT');
    console.log('Customer support tables are ready.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
})().catch((error) => {
  console.error('Support migration failed:', error.message);
  process.exitCode = 1;
});

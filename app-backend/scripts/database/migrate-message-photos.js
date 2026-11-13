process.env.KALIRENT_DATABASE_ADMIN = '1';
const fs = require('node:fs');
const path = require('node:path');
const db = require('../../src/config/database');
async function main() {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261110-message-photos.sql'), 'utf8'));
    await client.query('COMMIT');
    console.log('Message photo migration applied. Existing conversations were preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
main().catch(error => { console.error('Message photo migration failed:', error.message); process.exitCode = 1; }).finally(() => db.end());

process.env.KALIRENT_DATABASE_ADMIN='1';
const fs = require('node:fs');
const path = require('node:path');
const db = require('../../src/config/database');
async function main() {
  const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations/20261105-conversation-inbox-state.sql'), 'utf8');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('Conversation inbox migration applied. Existing messages were preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
main().catch(error => { console.error('Conversation inbox migration failed:', error.message); process.exitCode = 1; }).finally(() => db.end());

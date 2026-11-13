process.env.KALIRENT_DATABASE_ADMIN = '1';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../../src/config/database');
async function migrate() {
  const name = '20261112-message-videos.sql',
    sql = fs.readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('kalirent-schema-migrations'))");
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    await client.query(sql);
    await client.query(
      'INSERT INTO schema_migrations(name,checksum) VALUES($1,$2) ON CONFLICT(name) DO NOTHING',
      [name, crypto.createHash('sha256').update(sql).digest('hex')],
    );
    await client.query('COMMIT');
    console.log('Private message video storage migration applied. Existing messages preserved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
migrate()
  .catch((error) => {
    console.error('Message video migration failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());

process.env.KALIRENT_DATABASE_ADMIN = '1';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../../src/config/database');
async function migrate() {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('kalirent-schema-migrations'))");
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    const name = '20261111-user-public-ids.sql';
    const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const previous = (
      await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name])
    ).rows[0];
    if (previous && previous.checksum !== checksum) throw Error('An applied migration was edited.');
    if (!previous) {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [
        name,
        checksum,
      ]);
    }
    await client.query('COMMIT');
    console.log(
      previous
        ? 'Public user IDs are already configured.'
        : 'Public user IDs added. Existing numeric keys and relationships preserved.',
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
}
migrate().catch(() => {
  console.error('Public user ID migration failed; no changes were committed.');
  process.exitCode = 1;
});

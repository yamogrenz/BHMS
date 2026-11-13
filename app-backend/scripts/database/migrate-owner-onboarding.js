process.env.KALIRENT_DATABASE_ADMIN='1';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../../src/config/database');
const name = '20261107-owner-onboarding.sql';
(async () => {
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('kalirent-schema-migrations'))");
    await client.query('BEGIN');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8'),
      checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const existing = (
      await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name])
    ).rows[0];
    if (existing && existing.checksum !== checksum)
      throw new Error('Applied owner migration was changed.');
    if (!existing) {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [
        name,
        checksum,
      ]);
    }
    await client.query('COMMIT');
    console.log('Owner onboarding schema is ready.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('kalirent-schema-migrations'))");
    client.release();
    await db.end();
  }
})().catch(() => {
  console.error(
    'Owner onboarding migration failed. Check database connectivity and migration prerequisites.',
  );
  process.exitCode = 1;
});

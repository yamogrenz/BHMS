// Apply this additive release without replaying or rewriting unrelated migration history.
process.env.KALIRENT_DATABASE_ADMIN = '1';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const db = require('../../src/config/database');
async function migrate() {
  const name = '20261112-property-permit-renewals.sql',
    sql = fs.readFileSync(path.join(__dirname, '../../database/migrations', name), 'utf8'),
    checksum = crypto.createHash('sha256').update(sql).digest('hex');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('kalirent-schema-migrations'))");
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    const applied = (
      await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name])
    ).rows[0];
    if (applied) {
      if (applied.checksum !== checksum)
        throw Error('The applied permit migration checksum differs. No changes were made.');
      await client.query('COMMIT');
      console.log('Permit renewal migration is already applied.');
      return;
    }
    const columns = (
      await client.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='boarding_houses'",
      )
    ).rows.map((r) => r.column_name);
    if (
      !['id', 'owner_id', 'status', 'permit_details', 'permit_images', 'updated_at'].every((c) =>
        columns.includes(c),
      )
    )
      throw Error('Apply the property permit metadata prerequisites first.');
    const dependencies = (
      await client.query(
        "SELECT to_regclass('images') IS NOT NULL AS images,to_regclass('account_notifications') IS NOT NULL AS notifications,to_regclass('users') IS NOT NULL AS users",
      )
    ).rows[0];
    if (!dependencies.images || !dependencies.notifications || !dependencies.users)
      throw Error('Apply document storage and notification prerequisites first.');
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [
      name,
      checksum,
    ]);
    await client.query('COMMIT');
    console.log(
      'Applied ' +
        name +
        '. Previous permit evidence and unrelated migration checksums were preserved.',
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
migrate()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());

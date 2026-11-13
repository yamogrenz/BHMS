// One-time local hardening. Never prints keys, connection strings or passwords.
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { envFile } = require('../../src/config/paths');
require('../../src/config/environment');
async function run() {
  const { Client } = require('pg');
  const user = process.env.MIGRATION_DB_USER || process.env.DB_USER,
    password = process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD;
  if (!['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST))
    throw new Error(
      'This setup command is restricted to a local database. Provision production roles through your host.',
    );
  const db = new Client({
    user,
    password,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_DATABASE,
  });
  await db.connect();
  let text = fs.readFileSync(envFile, 'utf8');
  const set = (name, value) => {
    const line = name + '=' + JSON.stringify(value);
    const re = new RegExp('^' + name + '=.*$', 'm');
    text = re.test(text) ? text.replace(re, () => line) : text.trimEnd() + '\n' + line + '\n';
  };
  try {
    const role = 'kalirent_app',
      runtimePassword = randomBytes(32).toString('hex');
    await db.query('BEGIN');
    const exists = (await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount;
    await db.query(
      `${exists ? 'ALTER' : 'CREATE'} ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${runtimePassword}'`,
    );
    const quote = (v) => '"' + v.replaceAll('"', '""') + '"';
    await db.query('GRANT CONNECT ON DATABASE ' + quote(process.env.DB_DATABASE) + ' TO ' + role);
    await db.query('GRANT USAGE ON SCHEMA public TO ' + role);
    await db.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ' + role);
    await db.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ' + role);
    await db.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE ' +
        quote(user) +
        ' IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO ' +
        role,
    );
    await db.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE ' +
        quote(user) +
        ' IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO ' +
        role,
    );
    set('MIGRATION_DB_USER', user);
    set('MIGRATION_DB_PASSWORD', password);
    set('DB_USER', role);
    set('DB_PASSWORD', runtimePassword);
    set('JWT_SECRET', randomBytes(48).toString('hex'));
    // Preserve encryption keys on subsequent runs; replacing them destroys access to existing encrypted data.
    for (const name of ['AUTH_DATA_KEY', 'BACKUP_ENCRYPTION_KEY'])
      if (!process.env[name]) set(name, randomBytes(32).toString('hex'));
    const tmp = envFile + '.security-tmp';
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    await db.query('COMMIT');
    fs.renameSync(tmp, envFile);
    console.log(
      'Local signing key rotated, encryption keys configured, and restricted runtime database role enabled. Existing logins must sign in again.',
    );
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}
if (require.main === module)
  run().catch(() => {
    console.error(
      'Local security setup failed. Verify migration credentials and remove an incomplete .env.security-tmp before retrying. No credentials were printed.',
    );
    process.exitCode = 1;
  });
module.exports = { run };

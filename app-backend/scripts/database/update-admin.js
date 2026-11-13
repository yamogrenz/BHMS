const { createPasswordHash } = require('../../src/shared/passwords');
const { audit } = require('../../src/shared/persistent-rate-limit');

function fail(message) {
  return Object.assign(new Error(message), { safe: true });
}

// The caller owns BEGIN/COMMIT/ROLLBACK when composing an approved account operation.
async function updateAdminInTransaction(client, settings, makeHash = createPasswordHash) {
  const id = String(settings.ADMIN_ID || '').trim();
  const currentEmail = String(settings.ADMIN_CURRENT_EMAIL || '')
    .trim()
    .toLowerCase();
  const email = String(settings.ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  if ((!id && !currentEmail) || (id && currentEmail))
    throw fail('Set exactly one target: ADMIN_ID or ADMIN_CURRENT_EMAIL.');
  if (id && !/^[1-9]\d*$/.test(id)) throw fail('ADMIN_ID must be a positive account ID.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw fail('Set ADMIN_EMAIL to your new email address.');
  if (!settings.ADMIN_PASSWORD) throw fail('Set ADMIN_PASSWORD to your new unique password.');

  const target = (
    await client.query(
      `SELECT id,full_name,email,role FROM users WHERE ${id ? 'id=$1' : 'lower(email)=$1'} FOR UPDATE`,
      [id || currentEmail],
    )
  ).rows;
  if (target.length !== 1 || target[0].role !== 'admin')
    throw fail('The selected account must be an existing administrator. No account was changed.');
  const admin = target[0];
  if (
    (await client.query('SELECT id FROM users WHERE lower(email)=$1 AND id<>$2', [email, admin.id]))
      .rowCount
  )
    throw fail('The new email is unavailable. No account was changed.');
  const hash = await makeHash(settings.ADMIN_PASSWORD, { email, fullName: admin.full_name });
  await client.query(
    `UPDATE users SET email=$1::text,password_hash=$2::text,password_changed_at=NOW(),updated_at=NOW(),
       email_verified_at=CASE WHEN lower(email)=$1::text THEN email_verified_at ELSE NULL END,
       session_version=session_version+1 WHERE id=$3::bigint AND role='admin'`,
    [email, hash, admin.id],
  );
  await client.query(
    'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
    [admin.id],
  );
  await audit(
    client,
    { ip: 'local-admin-operation' },
    'admin_credentials_changed',
    admin.id,
    email,
  );
  return { id: admin.id, email };
}

async function updateAdmin(db, settings, makeHash = createPasswordHash) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const updated = await updateAdminInTransaction(client, settings, makeHash);
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  process.env.KALIRENT_DATABASE_ADMIN = '1';
  const db = require('../../src/config/database');
  try {
    const updated = await updateAdmin(db, process.env);
    console.log(
      `Administrator #${updated.id} updated. Its ID, records and authenticator settings were preserved. Sign in with the new email and password.`,
    );
  } catch (error) {
    const message =
      error.safe || [400, 503].includes(error.status)
        ? error.message
        : error.code === '23505'
          ? 'The new email is unavailable. No account was changed.'
          : 'Administrator update failed. No changes were committed. Check database access and configuration.';
    console.error(message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

if (require.main === module) void main();
module.exports = { updateAdmin, updateAdminInTransaction };

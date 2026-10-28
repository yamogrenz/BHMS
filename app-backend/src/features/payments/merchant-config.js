const { db } = require('../../shared/http-helpers');
const provider = require('./paymongo');
const vault = require('./credential-vault');
const { positiveId } = require('./payment-fields');
const linked = require('./linked-accounts');

async function storedAccount(ownerId, connection = db) {
  if (!positiveId(ownerId)) return null;
  return (
    (
      await connection.query(
        'SELECT owner_id,encrypted_credentials,credential_fingerprint,livemode,active,verified_at FROM owner_payment_accounts WHERE owner_id=$1',
        [Number(ownerId)],
      )
    ).rows[0] || null
  );
}
// Historical attempts only. New checkout never falls back to owner credentials.
async function resolveLegacyOwnerConfig(ownerId, connection = db) {
  if (!positiveId(ownerId)) return null;
  const row = await storedAccount(ownerId, connection);
  if (!row?.owner_id) return provider.ownerConfig(ownerId);
  if (!row.active || !row.encrypted_credentials) return null;
  try {
    const credentials = vault.unseal(ownerId, row.encrypted_credentials);
    const prefix = `PAYMONGO_OWNER_${Number(ownerId)}`;
    return provider.ownerConfig(ownerId, {
      ...process.env,
      [`${prefix}_SECRET_KEY`]: credentials.secretKey,
      [`${prefix}_WEBHOOK_SECRET`]: credentials.webhookSecret,
    });
  } catch {
    return null;
  }
}
function webhookUrl(ownerId) {
  if (!positiveId(ownerId)) return null;
  try {
    const url = new URL(process.env.PUBLIC_API_URL);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !['', '/'].includes(url.pathname)
    )
      return null;
    return `${url.origin}/api/payments/webhooks/paymongo/${Number(ownerId)}`;
  } catch {
    return null;
  }
}
async function resolveAttemptConfig(attempt) {
  if (!attempt.linked_account_id) return resolveLegacyOwnerConfig(attempt.owner_id);
  const platform = provider.platformConfig();
  if (
    !platform ||
    platform.live !== attempt.livemode ||
    platform.parentAccountId !== attempt.parent_account_id
  )
    return null;
  const row = await linked.storedLinkedAccount(attempt.owner_id, attempt.livemode);
  if (row?.linked_account_id !== attempt.linked_account_id) return null;
  return linked.configFromRow(row, platform, false);
}
module.exports = {
  storedAccount,
  resolveOwnerConfig: linked.resolveLinkedConfig,
  resolveLegacyOwnerConfig,
  resolveAttemptConfig,
  webhookUrl,
};

const fs = require('node:fs');
const path = require('node:path');
const policy = require('../../src/features/legal/legal-policy');
const acknowledgment = () => ({
  privacyAcknowledged: true,
  privacyNoticeVersion: policy.PRIVACY_VERSION,
  termsAccepted: true,
  termsVersion: policy.TERMS_VERSION,
});
const identity = () => ({ identityConsent: true, identityConsentVersion: policy.IDENTITY_VERSION });
async function install(client) {
  const table = (
    await client.query("SELECT relpersistence FROM pg_class WHERE oid='users'::regclass")
  ).rows[0];
  if (table.relpersistence !== 't') throw Error('Legal fixtures require temporary users');
  await client.query(
    fs
      .readFileSync(
        path.join(__dirname, '../../database/migrations/20261113-zz-legal-acknowledgments.sql'),
        'utf8',
      )
      .replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'),
  );
}
module.exports = { acknowledgment, identity, install };

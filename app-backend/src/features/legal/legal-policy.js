const PRIVACY_VERSION = '2026-12-09.1';
const TERMS_VERSION = '2026-12-09.1';
const IDENTITY_VERSION = '2026-11-13.1';
const CONTACT_EMAIL = 'corelink.bhms@gmail.com';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function validateAcknowledgment(value) {
  if (!value || value.privacyAcknowledged !== true || value.termsAccepted !== true)
    throw fail('Acknowledge the Privacy Notice and agree to the Terms of Use before continuing.');
  if (value.privacyNoticeVersion !== PRIVACY_VERSION || value.termsVersion !== TERMS_VERSION)
    throw fail(
      'The Privacy Notice or Terms of Use changed. Reload, review the current documents and acknowledge them again.',
      409,
    );
  // Timestamps and sources are supplied by the server, never accepted from the browser.
  return { privacyNoticeVersion: PRIVACY_VERSION, termsVersion: TERMS_VERSION };
}
function validateIdentityConsent(body) {
  if (body.identityConsent !== true)
    throw fail(
      'Give permission for owner identity verification before uploading documents or submitting your application.',
    );
  if (body.identityConsentVersion !== IDENTITY_VERSION)
    throw fail(
      'The identity verification notice changed. Reload and review it before continuing.',
      409,
    );
}
async function record(client, userId, kind, version, source, timestamp = null) {
  await client.query(
    `INSERT INTO account_legal_acknowledgments(user_id,document_kind,document_version,source,acknowledged_at)
     VALUES($1,$2,$3,$4,COALESCE($5::timestamptz,NOW())) ON CONFLICT(user_id,document_kind,document_version) DO NOTHING`,
    [userId, kind, version, source, timestamp],
  );
}
async function recordAcknowledgment(client, userId, versions, source, timestamp = null) {
  await record(client, userId, 'privacy_notice', versions.privacyNoticeVersion, source, timestamp);
  await record(client, userId, 'terms_of_use', versions.termsVersion, source, timestamp);
}
async function read(client, userId) {
  return (
    await client.query(
      'SELECT document_kind,document_version,acknowledged_at FROM account_legal_acknowledgments WHERE user_id=$1 ORDER BY acknowledged_at DESC,document_kind',
      [userId],
    )
  ).rows;
}
module.exports = {
  PRIVACY_VERSION,
  TERMS_VERSION,
  IDENTITY_VERSION,
  CONTACT_EMAIL,
  validateAcknowledgment,
  validateIdentityConsent,
  record,
  recordAcknowledgment,
  read,
};

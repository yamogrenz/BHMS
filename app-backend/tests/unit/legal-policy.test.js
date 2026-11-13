const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const policy = require('../../src/features/legal/legal-policy');
const { acknowledgment } = require('../helpers/legal-fixture');
test('legal version validation accepts only explicit booleans and returns trusted versions', () => {
  for (const changes of [
    { privacyAcknowledged: 'true' },
    { termsAccepted: 1 },
    { privacyAcknowledged: false },
    { termsAccepted: false },
  ])
    assert.throws(
      () => policy.validateAcknowledgment({ ...acknowledgment(), ...changes }),
      (e) => e.status === 400,
    );
  for (const changes of [{ privacyNoticeVersion: 'old' }, { termsVersion: null }])
    assert.throws(
      () => policy.validateAcknowledgment({ ...acknowledgment(), ...changes }),
      (e) => e.status === 409,
    );
  assert.deepEqual(
    policy.validateAcknowledgment({ ...acknowledgment(), userId: 999, timestamp: '1999' }),
    { privacyNoticeVersion: policy.PRIVACY_VERSION, termsVersion: policy.TERMS_VERSION },
  );
});
test('frontend and backend legal versions and public privacy contact stay in sync', () => {
  const ui = fs.readFileSync(
    path.join(__dirname, '../../../app-ui/src/app/services/legal-policy.ts'),
    'utf8',
  );
  for (const [key, value] of Object.entries({
    PRIVACY_NOTICE_VERSION: policy.PRIVACY_VERSION,
    TERMS_OF_USE_VERSION: policy.TERMS_VERSION,
    IDENTITY_CONSENT_VERSION: policy.IDENTITY_VERSION,
    PRIVACY_CONTACT: policy.CONTACT_EMAIL,
  }))
    assert(new RegExp(key + '\\s*=\\s*[\'"]' + value.replaceAll('.', '\\.') + '[\'"]').test(ui));
});
test('legal migration does not fabricate acknowledgment history for existing accounts', () => {
  const sql = fs.readFileSync(
    path.join(__dirname, '../../database/migrations/20261113-zz-legal-acknowledgments.sql'),
    'utf8',
  );
  assert(!/INSERT\s+INTO/i.test(sql));
  assert(/PRIMARY KEY\s*\(user_id,\s*document_kind,\s*document_version\)/.test(sql));
});

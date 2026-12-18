const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { encode, decode, code, verify } = require('../../src/features/auth/totp');
const { seal, open } = require('../../src/shared/secret-box');
test('authenticator implementation matches RFC 4226 and 6238 known vectors', () => {
  const secret = encode(Buffer.from('12345678901234567890'));
  assert.equal(decode(secret).toString(), '12345678901234567890');
  const hotp = [
    '755224',
    '287082',
    '359152',
    '969429',
    '338314',
    '254676',
    '287922',
    '162583',
    '399871',
    '520489',
  ];
  hotp.forEach((expected, counter) => assert.equal(code(secret, counter), expected));
  for (const [seconds, expected] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])
    assert.equal(code(secret, Math.floor(seconds / 30), 8), expected);
  const now = 1234567890000,
    step = Math.floor(now / 30000),
    value = code(secret, step);
  assert.equal(verify(secret, value, -1, now), step);
  assert.equal(verify(secret, value, step, now), null);
  assert.equal(verify(secret, value, -1, now + 120000), null);
});
test('authenticated encryption rejects modified ciphertext, wrong keys and context substitution', () => {
  const previous = process.env.AUTH_DATA_KEY;
  try {
    process.env.AUTH_DATA_KEY = randomBytes(32).toString('hex');
    const sealed = seal(Buffer.from('synthetic private data'), 'mfa:1');
    assert.equal(open(sealed, 'mfa:1').toString(), 'synthetic private data');
    assert.throws(() => open(sealed, 'mfa:2'));
    const corrupted = Buffer.from(sealed, 'base64');
    corrupted[15] ^= 1;
    assert.throws(() => open(corrupted.toString('base64'), 'mfa:1'));
    process.env.AUTH_DATA_KEY = randomBytes(32).toString('hex');
    assert.throws(() => open(sealed, 'mfa:1'));
  } finally {
    if (previous === undefined) delete process.env.AUTH_DATA_KEY;
    else process.env.AUTH_DATA_KEY = previous;
  }
});
test('production refuses weak secrets, insecure origins, a superuser and plaintext remote DB connections', () => {
  const { validate } = require('../../src/config/security-environment');
  const env = {
    NODE_ENV: 'production',
    JWT_SECRET: '1a'.repeat(48),
    AUTH_DATA_KEY: '2b'.repeat(32),
    APP_PUBLIC_URL: 'https://example.test',
    DB_HOST: 'db.example.test',
    DB_SSL: 'true',
    DB_USER: 'kalirent_app',
    CORS_ORIGINS: 'https://example.test',
    RESEND_API_KEY: 'synthetic',
    INVITATION_EMAIL_FROM: 'KALIrent <alerts@example.test>',
  };
  assert.doesNotThrow(() => validate(env));
  assert.throws(() => validate({ NODE_ENV: 'development', KALIRENT_DATABASE_ADMIN: '1' }), /maintenance jobs/);
  for (const change of [
    { JWT_SECRET: 'placeholder' },
    { AUTH_DATA_KEY: undefined },
    { JWT_SECRET: env.AUTH_DATA_KEY.toUpperCase() },
    { BACKUP_ENCRYPTION_KEY: '3c'.repeat(32) },
    { MIGRATION_DB_USER: 'maintenance' },
    { MIGRATION_DB_PASSWORD: 'synthetic' },
    { APP_PUBLIC_URL: 'http://example.test' },
    { DB_USER: 'postgres' },
    { KALIRENT_DATABASE_ADMIN: '1' },
    { DB_SSL: 'false' },
    { CORS_ORIGINS: 'https://*.example.test' },
    { INVITATION_EMAIL_FROM: 'onboarding@resend.dev' },
  ])
    assert.throws(() => validate({ ...env, ...change }), JSON.stringify(change));
});

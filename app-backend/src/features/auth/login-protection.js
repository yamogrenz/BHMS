const { randomInt, timingSafeEqual } = require('node:crypto');
const { consume, fingerprint } = require('../../shared/persistent-rate-limit');
const { digest } = require('../../shared/secret-box');
const proofs = require('./security-proofs');
const mail = require('./auth-mail');
const code = () => String(randomInt(0, 1000000)).padStart(6, '0');
const matches = (token, supplied, expected) =>
  typeof supplied === 'string' &&
  /^\d{6}$/.test(supplied) &&
  timingSafeEqual(Buffer.from(digest(token + ':' + supplied)), Buffer.from(expected));
async function failed(db, email) {
  await consume(db, 'login-account-failures', email, 6, 15 * 60000);
}
async function risky(db, email) {
  const row = (
    await db.query('SELECT count FROM auth_rate_limits WHERE key=$1 AND expires_at>NOW()', [
      'login-account-failures:' + fingerprint(email),
    ])
  ).rows[0];
  return Number(row?.count || 0) >= 6;
}
async function beginEmail(db, req, user, kind, action = '', sessionId = null) {
  const budget = await consume(db, 'security-email', user.id, 5, 15 * 60000);
  if (!budget.allowed)
    throw Object.assign(proofs.failure(429, 'Too many verification requests. Try again later.'), {
      retryAfter: budget.retry,
    });
  const challenge = await proofs.create(
    db,
    req,
    kind,
    { email: user.email },
    user,
    action,
    sessionId,
  );
  const value = code(),
    hash = digest(challenge),
    codeHash = digest(challenge + ':' + value);
  const { seal } = require('../../shared/secret-box');
  await db.query('UPDATE auth_proofs SET secret=$2 WHERE token_hash=$1', [
    hash,
    seal(Buffer.from(JSON.stringify({ email: user.email, codeHash })), 'auth-proof:' + hash),
  ]);
  await mail.enqueue(db, 'security-code', {
    email: user.email,
    userId: user.id,
    challengeHash: hash,
    code: value,
    codeHash,
    kind,
  });
  return {
    challenge,
    method: 'email',
    maskedEmail: user.email.slice(0, 1) + '***@' + user.email.split('@')[1],
  };
}
module.exports = { failed, risky, beginEmail, matches };

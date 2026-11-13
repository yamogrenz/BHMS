const express = require('express');
const { randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const db = require('../../config/database');
const { authenticateToken } = require('../../shared/auth');
const { createPasswordHash, verifyPassword } = require('../../shared/passwords');
const { digest, seal, open } = require('../../shared/secret-box');
const { consume, limit, audit } = require('../../shared/persistent-rate-limit');
const { activeSessionSql } = require('../../shared/session-policy');
const { mailConfigured, validEmail } = require('../invitations/invitation-mail');
const { enqueue } = require('./auth-mail');
const { browserSession } = require('./sessions');
const router = express.Router();
const purpose = 'password-change';
const validChallenge = (value) => typeof value === 'string' && /^[\w-]{43}$/.test(value);
const code = () => String(randomInt(0, 1000000)).padStart(6, '0');
const failure = (status, message, code, extra = {}) =>
  Object.assign(new Error(message), { status, code, ...extra });
const invalid = () =>
  failure(
    400,
    'This code is expired or no longer available. Start the password change again.',
    'PASSWORD_CHANGE_EXPIRED',
  );
const maskedEmail = (email) => {
  const [local, domain] = email.split('@');
  return local.slice(0, 1) + '***@' + domain;
};
async function account(client, req) {
  const result = await client.query(
    `SELECT u.*,s.id AS current_session FROM users u
    JOIN auth_sessions s ON s.user_id=u.id
    WHERE u.id=$1 AND s.id=$2 AND u.session_version=$3 AND s.origin=$4 AND ${activeSessionSql}
    FOR UPDATE OF u,s`,
    [req.user.sub, req.user.sid, req.user.ver, req.sessionOrigin],
  );
  if (!result.rowCount)
    throw failure(401, 'Your session has expired. Sign in again.', 'SESSION_EXPIRED');
  return result.rows[0];
}
async function pending(client, req, user) {
  if (!validChallenge(req.body?.challenge)) throw invalid();
  const key = digest(req.body.challenge);
  const result = await client.query(
    `SELECT * FROM auth_challenges WHERE token_hash=$1 AND user_id=$2
    AND purpose=$3 AND version=$4 AND used_at IS NULL AND attempts<5 AND expires_at>clock_timestamp() FOR UPDATE`,
    [key, user.id, purpose, user.session_version],
  );
  if (!result.rowCount) throw invalid();
  const row = result.rows[0],
    data = JSON.parse(open(row.secret, purpose + ':' + key).toString());
  if (data.sessionId !== req.user.sid || data.email !== user.email) throw invalid();
  return { key, row, data };
}
async function reserveEmail(client, userId) {
  const cooldown = await consume(client, 'password-change-cooldown', userId, 1, 60000);
  if (!cooldown.allowed)
    throw failure(429, 'Please wait before requesting another code.', 'PASSWORD_CHANGE_COOLDOWN', {
      retryAfter: cooldown.retry,
    });
  const budget = await consume(client, 'password-change-email', userId, 5, 15 * 60000);
  if (!budget.allowed)
    throw failure(429, 'Too many email requests. Try again later.', 'PASSWORD_CHANGE_COOLDOWN', {
      retryAfter: budget.retry,
    });
}
async function queueCode(client, key, user, data, value, expiresAt) {
  await enqueue(
    client,
    'password-change',
    {
      email: user.email,
      userId: user.id,
      challengeHash: key,
      codeHash: data.codeHash,
      sessionId: data.sessionId,
      version: Number(user.session_version),
      code: value,
    },
    expiresAt,
  );
}
function response(res, challenge, user, expiresAt) {
  const now = new Date();
  res.status(202).json({
    challenge,
    maskedEmail: maskedEmail(user.email),
    expiresAt,
    serverNow: now.toISOString(),
    resendAvailableAt: new Date(now.getTime() + 60000).toISOString(),
    message:
      'A verification code is on its way to your registered email. Your password has not changed.',
  });
}
function route(handler) {
  return async (req, res, next) => {
    let client;
    try {
      client = await db.connect();
      await handler(req, res, client);
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      if (!error.status) return next(error);
      if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
      res.status(error.status).json({
        code: error.code,
        message: error.message,
        ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
      });
    } finally {
      client?.release();
    }
  };
}

router.post(
  '/password-change/request',
  authenticateToken,
  browserSession,
  limit('password-change-request', 5, 15 * 60000),
  route(async (req, res, client) => {
    const snapshot = (await client.query('SELECT * FROM users WHERE id=$1', [req.user.sub]))
      .rows[0];
    if (!(await verifyPassword(req.body?.currentPassword, snapshot?.password_hash)).matches)
      throw failure(403, 'Current password is incorrect. Try again.', 'CURRENT_PASSWORD_INVALID');
    if (!mailConfigured() || !validEmail(snapshot.email))
      throw failure(
        503,
        'Email verification is unavailable. Your password has not changed. Try again later.',
        'PASSWORD_CHANGE_EMAIL_UNAVAILABLE',
      );
    const passwordHash = await createPasswordHash(req.body?.password, {
      fullName: snapshot.full_name,
      email: snapshot.email,
    });
    await client.query('BEGIN');
    const user = await account(client, req);
    if (user.password_hash !== snapshot.password_hash || user.email !== snapshot.email)
      throw failure(
        409,
        'Your account changed. Start the password change again.',
        'PASSWORD_CHANGE_EXPIRED',
      );
    await reserveEmail(client, user.id);
    const challenge = randomBytes(32).toString('base64url'),
      key = digest(challenge),
      value = code();
    const data = {
      passwordHash,
      sessionId: req.user.sid,
      email: user.email,
      codeHash: digest(challenge + ':' + value),
    };
    const expiresAt = new Date(Date.now() + 5 * 60000).toISOString();
    await client.query(
      'UPDATE auth_challenges SET used_at=NOW(),secret=NULL WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',
      [user.id, purpose],
    );
    await client.query(
      `INSERT INTO auth_challenges(token_hash,user_id,version,purpose,secret,expires_at)
      VALUES($1,$2,$3,$4,$5,$6)`,
      [
        key,
        user.id,
        user.session_version,
        purpose,
        seal(Buffer.from(JSON.stringify(data)), purpose + ':' + key),
        expiresAt,
      ],
    );
    await queueCode(client, key, user, data, value, expiresAt);
    await audit(client, req, 'password_change_requested', user.id);
    await client.query('COMMIT');
    response(res, challenge, user, expiresAt);
  }),
);

router.post(
  '/password-change/resend',
  authenticateToken,
  browserSession,
  limit('password-change-resend', 10, 15 * 60000),
  route(async (req, res, client) => {
    if (!mailConfigured())
      throw failure(
        503,
        'Email verification is temporarily unavailable. Try again later.',
        'PASSWORD_CHANGE_EMAIL_UNAVAILABLE',
      );
    await client.query('BEGIN');
    const user = await account(client, req),
      saved = await pending(client, req, user);
    await reserveEmail(client, user.id);
    let value;
    do {
      value = code();
    } while (digest(req.body.challenge + ':' + value) === saved.data.codeHash);
    const expiresAt = new Date(Date.now() + 5 * 60000).toISOString();
    saved.data.codeHash = digest(req.body.challenge + ':' + value);
    // Attempts belong to the whole request; resending never resets the guess budget.
    await client.query('UPDATE auth_challenges SET secret=$2,expires_at=$3 WHERE token_hash=$1', [
      saved.key,
      seal(Buffer.from(JSON.stringify(saved.data)), purpose + ':' + saved.key),
      expiresAt,
    ]);
    await queueCode(client, saved.key, user, saved.data, value, expiresAt);
    await client.query('COMMIT');
    response(res, req.body.challenge, user, expiresAt);
  }),
);

router.post(
  '/password-change/confirm',
  authenticateToken,
  browserSession,
  limit('password-change-confirm', 30, 15 * 60000),
  route(async (req, res, client) => {
    if (typeof req.body?.code !== 'string' || !/^\d{6}$/.test(req.body.code))
      throw failure(
        400,
        'Enter the six-digit code from your email.',
        'PASSWORD_CHANGE_CODE_INVALID',
      );
    await client.query('BEGIN');
    const user = await account(client, req),
      saved = await pending(client, req, user);
    const expected = Buffer.from(saved.data.codeHash, 'hex'),
      actual = Buffer.from(digest(req.body.challenge + ':' + req.body.code), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      const remaining = Math.max(0, 4 - saved.row.attempts);
      await client.query(
        `UPDATE auth_challenges SET attempts=attempts+1,
        used_at=CASE WHEN attempts>=4 THEN NOW() ELSE used_at END,
        secret=CASE WHEN attempts>=4 THEN NULL ELSE secret END WHERE token_hash=$1`,
        [saved.key],
      );
      await audit(client, req, 'password_change_code_failed', user.id);
      await client.query('COMMIT');
      return res.status(400).json({
        code: remaining ? 'PASSWORD_CHANGE_CODE_INVALID' : 'PASSWORD_CHANGE_EXPIRED',
        message: remaining
          ? 'Incorrect code. ' + remaining + ' attempts left.'
          : 'Too many incorrect codes. Start the password change again.',
        attemptsRemaining: remaining,
      });
    }
    if (
      typeof saved.data.passwordHash !== 'string' ||
      !saved.data.passwordHash.startsWith('$argon2id$')
    )
      throw new Error('Invalid pending password hash');
    await client.query(
      'UPDATE users SET password_hash=$2,session_version=session_version+1,password_changed_at=NOW() WHERE id=$1',
      [user.id, saved.data.passwordHash],
    );
    await client.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
      [user.id],
    );
    await client.query(
      'UPDATE auth_challenges SET used_at=NOW(),secret=NULL WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',
      [user.id, purpose],
    );
    await client.query(
      'UPDATE password_resets SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL',
      [user.id],
    );
    await audit(client, req, 'password_changed', user.id);
    await enqueue(client, 'notice', {
      email: user.email,
      subject: 'Your KALIrent password changed',
      text: 'Your password was changed after email verification. All signed-in devices were signed out. If this was not you, reset your password and contact KALIrent Support.',
    });
    await client.query('COMMIT');
    res.json({ message: 'Password changed. Sign in again on your devices.' });
  }),
);

router.post(
  '/password-change/cancel',
  authenticateToken,
  browserSession,
  limit('password-change-cancel', 20, 15 * 60000),
  route(async (req, res, client) => {
    if (!validChallenge(req.body?.challenge)) throw invalid();
    await client.query('BEGIN');
    const user = await account(client, req),
      key = digest(req.body.challenge);
    const row = (
      await client.query(
        'SELECT secret FROM auth_challenges WHERE token_hash=$1 AND user_id=$2 AND purpose=$3 AND used_at IS NULL FOR UPDATE',
        [key, user.id, purpose],
      )
    ).rows[0];
    if (row?.secret) {
      const data = JSON.parse(open(row.secret, purpose + ':' + key).toString());
      if (data.sessionId !== req.user.sid) throw invalid();
      await client.query(
        'UPDATE auth_challenges SET used_at=NOW(),secret=NULL WHERE token_hash=$1',
        [key],
      );
    }
    await client.query('COMMIT');
    res.sendStatus(204);
  }),
);
module.exports = router;

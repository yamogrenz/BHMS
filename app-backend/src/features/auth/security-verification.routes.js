const express = require('express');
const db = require('../../config/database');
const { authenticateToken } = require('../../shared/auth');
const { limit, audit } = require('../../shared/persistent-rate-limit');
const { verifyPassword } = require('../../shared/passwords');
const { open } = require('../../shared/secret-box');
const sessions = require('./sessions'),
  proofs = require('./security-proofs'),
  protection = require('./login-protection'),
  totp = require('./totp');
const router = express.Router();
const actionValid = (value) =>
  typeof value === 'string' &&
  /^(receiving:[1-9]\d*|authenticator-setup|authenticator-disable)$/.test(value);
function canDisableAuthenticator(user) {
  if (!['owner', 'tenant'].includes(user.role))
    throw proofs.failure(403, 'Authenticator verification is required for this account.', 'MFA_REQUIRED');
  if (!user.mfa_secret)
    throw proofs.failure(409, 'Your authenticator is already off.', 'MFA_ALREADY_DISABLED');
}
function route(handler) {
  return async (req, res, next) => {
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const result = await handler(client, req, res);
      await client.query('COMMIT');
      if (result) res.json(result);
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
      if (error.status)
        res
          .status(error.status)
          .json({
            message: error.message,
            code: error.code,
            ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
          });
      else next(error);
    } finally {
      client?.release();
    }
  };
}
router.post(
  '/step-up/request',
  sessions.browserSession,
  authenticateToken,
  limit('step-up-request', 8, 15 * 60000),
  route(async (client, req) => {
    if (!actionValid(req.body?.action))
      throw proofs.failure(400, 'Choose a valid security action.');
    const user = await proofs.account(client, req);
    if (req.body.action === 'authenticator-disable') canDisableAuthenticator(user);
    if (!(await verifyPassword(req.body?.currentPassword, user.password_hash)).matches)
      throw proofs.failure(
        403,
        'Current password is incorrect. Try again.',
        'CURRENT_PASSWORD_INVALID',
      );
    if (user.mfa_secret)
      return {
        method: 'authenticator',
        challenge: await proofs.create(
          client,
          req,
          'step-up',
          {},
          user,
          req.body.action,
          req.user.sid,
        ),
      };
    return protection.beginEmail(client, req, user, 'step-up', req.body.action, req.user.sid);
  }),
);
router.post(
  '/step-up/verify',
  sessions.browserSession,
  authenticateToken,
  limit('step-up-verify', 30, 15 * 60000, (req) => req.ip),
  async (req, res, next) => {
    try {
      await proofs.attempt(db, req.body?.challenge, 'step-up', req.sessionOrigin);
      next();
    } catch (e) {
      next(e);
    }
  },
  route(async (client, req) => {
    const user = await proofs.account(client, req),
      row = await proofs.load(client, req, req.body.challenge, 'step-up', user);
    if (row.action === 'authenticator-disable') canDisableAuthenticator(user);
    if (user.mfa_secret) {
      const counter = totp.verify(
        open(user.mfa_secret, 'mfa:' + user.id).toString(),
        req.body.code,
        user.mfa_last_counter,
      );
      const { digest } = require('../../shared/secret-box');
      const supplied = req.body.code;
      const recovery =
        typeof supplied === 'string' && /^[a-fA-F0-9]{16}$/.test(supplied.trim())
          ? (user.mfa_recovery_codes || []).indexOf(digest(supplied.trim().toUpperCase()))
          : -1;
      if (counter === null && recovery < 0)
        throw proofs.failure(400, 'Enter a current authenticator code or an unused recovery code.');
      if (recovery >= 0) {
        const codes = [...user.mfa_recovery_codes];
        codes.splice(recovery, 1);
        await client.query('UPDATE users SET mfa_recovery_codes=$2::jsonb WHERE id=$1', [
          user.id,
          JSON.stringify(codes),
        ]);
        await audit(client, req, 'mfa_recovery_used', user.id);
      } else
        await client.query('UPDATE users SET mfa_last_counter=$2 WHERE id=$1', [user.id, counter]);
    } else if (
      row.data.email !== user.email ||
      !protection.matches(req.body.challenge, req.body.code, row.data.codeHash)
    )
      throw proofs.failure(400, 'The email code is incorrect. Try again.');
    await proofs.use(client, row);
    await audit(client, req, 'identity_verified', user.id);
    return { grant: await proofs.create(client, req, 'grant', {}, user, row.action, req.user.sid) };
  }),
);
router.post(
  '/mfa/disable',
  sessions.browserSession,
  authenticateToken,
  limit('mfa-disable', 5, 15 * 60000),
  route(async (client, req, res) => {
    const user = await proofs.account(client, req);
    canDisableAuthenticator(user);
    await proofs.grant(client, req, 'authenticator-disable', req.body?.grant);
    const updated = (
      await client.query(
        `UPDATE users SET mfa_secret=NULL,mfa_last_counter=-1,mfa_recovery_codes='[]'::jsonb,
        session_version=session_version+1 WHERE id=$1 RETURNING *`,
        [user.id],
      )
    ).rows[0];
    await client.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
      [user.id],
    );
    await client.query(
      'UPDATE auth_challenges SET used_at=NOW(),secret=NULL WHERE user_id=$1 AND used_at IS NULL',
      [user.id],
    );
    await client.query(
      "UPDATE auth_proofs SET used_at=NOW(),secret='' WHERE user_id=$1 AND used_at IS NULL",
      [user.id],
    );
    await audit(client, req, 'mfa_disabled', user.id);
    await require('./auth-mail').enqueue(client, 'notice', {
      email: user.email,
      subject: 'Your KALIrent authenticator was turned off',
      text: 'Your authenticator was turned off after identity verification. Authenticator sign-in codes and previous recovery codes no longer work. Other devices were signed out. If this was not you, reset your password and contact KALIrent Support immediately.',
    });
    return {
      ...(await sessions.issue(client, req, res, updated)),
      message: 'Authenticator turned off. Other devices were signed out.',
    };
  }),
);
router.post(
  '/login-email/verify',
  sessions.browserSession,
  limit('login-email-verify', 30, 15 * 60000, (req) => req.ip),
  async (req, res, next) => {
    try {
      await proofs.attempt(db, req.body?.challenge, 'login-email', req.sessionOrigin);
      next();
    } catch (e) {
      next(e);
    }
  },
  route(async (client, req, res) => {
    const row = await proofs.load(client, req, req.body.challenge, 'login-email');
    const user = (await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [row.user_id]))
      .rows[0];
    if (
      !user?.is_active ||
      user.account_status !== 'active' ||
      Number(user.session_version) !== Number(row.version) ||
      row.data.email !== user.email ||
      !protection.matches(req.body.challenge, req.body.code, row.data.codeHash)
    )
      throw proofs.failure(400, 'The code is incorrect or expired. Please try again.');
    await proofs.use(client, row);
    // Enabling MFA during an outstanding email challenge must never bypass it.
    if (user.role === 'admin' || user.mfa_secret)
      return require('./session.routes').beginMfa(user, client, req);
    return sessions.issue(client, req, res, user);
  }),
);
module.exports = router;

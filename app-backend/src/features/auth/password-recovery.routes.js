const express = require('express');
const { randomBytes, randomInt, createHash, timingSafeEqual } = require('node:crypto');
const db = require('../../config/database');
const { passwordProblem, createPasswordHash } = require('../../shared/passwords');
const { rateLimit, mailConfigured, validEmail } = require('../invitations/invitation-mail');
const router = express.Router();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const validToken = (value) => typeof value === 'string' && /^[\w-]{43}$/.test(value);
const invalidCode =
  'This code is incorrect, expired, or already used. Request a new code if needed.';
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post(
  '/forgot-password',
  require('../../shared/persistent-rate-limit').limit('forgot-ip', 5, 15 * 60000, (req) => req.ip),
  async (req, res, next) => {
    const email = typeof req.body?.email === 'string' ? req.body?.email.trim().toLowerCase() : '';
    const challenge = randomBytes(32).toString('base64url');
    try {
      if (validEmail(email)) await require('./auth-mail').requestReset(db, email, challenge);
      res
        .status(202)
        .json({
          challenge,
          message:
            'If an active account matches this email, a six-digit code will be sent. It expires in 10 minutes.',
        });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/verify-reset-code',
  require('../../shared/persistent-rate-limit').limit(
    'reset-code-ip',
    30,
    15 * 60000,
    (req) => req.ip,
  ),
  async (req, res) => {
    const { challenge, code } = req.body || {};
    if (!validToken(challenge) || typeof code !== 'string' || !/^\d{6}$/.test(code))
      return res.status(400).json({ message: invalidCode });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const reset = (
        await client.query(
          "SELECT r.id,r.otp_hash FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=$1 AND r.used_at IS NULL AND r.verified_at IS NULL AND r.otp_hash IS NOT NULL AND r.attempts<5 AND r.expires_at>NOW() AND u.is_active=TRUE AND u.account_status='active' FOR UPDATE OF r",
          [digest(challenge)],
        )
      ).rows[0];
      if (!reset) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: invalidCode });
      }
      const expected = Buffer.from(reset.otp_hash, 'hex');
      const supplied = Buffer.from(digest(`${challenge}:${code}`), 'hex');
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
        await client.query(
          'UPDATE password_resets SET attempts=attempts+1,used_at=CASE WHEN attempts>=4 THEN NOW() ELSE used_at END WHERE id=$1',
          [reset.id],
        );
        await client.query('COMMIT');
        return res.status(400).json({ message: invalidCode });
      }
      // Consume the code; only this new high-entropy grant can change the password.
      const token = randomBytes(32).toString('base64url');
      await client.query(
        "UPDATE password_resets SET token_hash=$2,otp_hash=NULL,verified_at=NOW(),expires_at=NOW()+INTERVAL '10 minutes' WHERE id=$1",
        [reset.id, digest(token)],
      );
      await client.query('COMMIT');
      res.json({ message: 'Email verified. Choose your new password.', token });
    } catch {
      if (client) await client.query('ROLLBACK');
      res.status(500).json({ message: 'Could not verify the code. Please try again.' });
    } finally {
      client?.release();
    }
  },
);

router.post(
  '/reset-password',
  require('../../shared/persistent-rate-limit').limit(
    'reset-password-ip',
    10,
    15 * 60000,
    (req) => req.ip,
  ),
  async (req, res) => {
    const { token, password } = req.body || {};
    if (!validToken(token) || passwordProblem(password))
      return res.status(400).json({
        message:
          passwordProblem(password) || 'Verify your email code before changing your password.',
      });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const reset = (
        await client.query(
          "SELECT r.id,r.user_id FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=$1 AND r.verified_at IS NOT NULL AND r.otp_hash IS NULL AND r.used_at IS NULL AND r.expires_at>NOW() AND u.is_active=TRUE AND u.account_status='active' FOR UPDATE OF r,u",
          [digest(token)],
        )
      ).rows[0];
      if (!reset) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message:
            'Your password reset session has expired or was already used. Request a new code.',
        });
      }
      const hash = await createPasswordHash(password);
      await client.query(
        'UPDATE users SET password_hash=$2,session_version=session_version+1,password_changed_at=NOW() WHERE id=$1',
        [reset.user_id, hash],
      );
      await client.query(
        'UPDATE password_resets SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL',
        [reset.user_id],
      );
      await require('../../shared/persistent-rate-limit').audit(
        client,
        req,
        'password_reset',
        reset.user_id,
      );
      const account = (await client.query('SELECT email FROM users WHERE id=$1', [reset.user_id]))
        .rows[0];
      await require('./auth-mail').enqueue(client, 'notice', {
        email: account.email,
        subject: 'Your KALIrent password changed',
        text: 'Your password was changed. If this was not you, reset your password immediately and contact support.',
      });
      await client.query('COMMIT');
      res.json({ message: 'Your password has been changed. Sign in again on each device.' });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      res
        .status(error.status || 500)
        .json({
          message: error.status ? error.message : 'Could not reset the password. Try again.',
        });
    } finally {
      client?.release();
    }
  },
);
module.exports = router;

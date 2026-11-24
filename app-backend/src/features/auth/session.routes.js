const express = require('express');
const db = require('../../config/database');
const { authenticateToken } = require('../../shared/auth');
const { randomBytes } = require('node:crypto');
const { digest, seal, open } = require('../../shared/secret-box');
const { limit, audit } = require('../../shared/persistent-rate-limit');
const sessions = require('./sessions');
const totp = require('./totp');
const { activeSessionSql } = require('../../shared/session-policy');
const router = express.Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.post(
  '/session',
  sessions.browserSession,
  limit('session-refresh', 60, 60000, (req) => req.ip),
  async (req, res, next) => {
    try {
      const user = await sessions.lookup(db, req);
      if (!user) {
        await sessions.revokeCookie(db, req, res);
        return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
      }
      res.json(sessions.response(user, user.sid));
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  '/activity',
  sessions.browserSession,
  limit('session-activity', 60, 60000, (req) => req.ip),
  async (req, res, next) => {
    try {
      const user = await sessions.lookup(db, req);
      const updated =
        user &&
        (
          await db.query(
            `UPDATE auth_sessions s SET last_seen_at=NOW() FROM users u
         WHERE s.id=$1 AND u.id=s.user_id AND ${activeSessionSql} RETURNING s.last_seen_at`,
            [user.sid],
          )
        ).rows[0];
      if (!updated) {
        await sessions.revokeCookie(db, req, res);
        return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
      }
      res.json(
        sessions.response({ ...user, session_last_seen_at: updated.last_seen_at }, user.sid),
      );
    } catch (error) {
      next(error);
    }
  },
);
router.post('/logout', sessions.browserSession, async (req, res, next) => {
  try {
    const user = await sessions.lookup(db, req);
    await sessions.revokeCookie(db, req, res);
    if (user) await audit(db, req, 'logout', user.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
router.post('/logout-all', authenticateToken, async (req, res, next) => {
  try {
    await db.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
      [req.user.sub],
    );
    await audit(db, req, 'logout_all', req.user.sub);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
router.get('/sessions', authenticateToken, async (req, res, next) => {
  try {
    res.json(
      (
        await db.query(
          `SELECT s.id,s.user_agent,s.created_at,s.last_seen_at,s.expires_at,(s.id=$2::uuid) AS current
    FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.user_id=$1 AND ${activeSessionSql}
    ORDER BY s.created_at DESC`,
          [req.user.sub, req.user.sid],
        )
      ).rows,
    );
  } catch (error) {
    next(error);
  }
});
router.delete('/sessions/:id', authenticateToken, async (req, res, next) => {
  if (!/^[a-f0-9-]{36}$/i.test(req.params.id)) return res.sendStatus(400);
  try {
    await db.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND id=$2', [
      req.user.sub,
      req.params.id,
    ]);
    await audit(db, req, 'session_revoked', req.user.sub);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});
async function challenge(client, user, purpose, secret = null, req = null) {
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO auth_challenges(token_hash,user_id,version,purpose,secret,origin,session_id,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,NOW()+INTERVAL '5 minutes')`,
    [
      digest(token),
      user.id,
      user.session_version,
      purpose,
      secret ? seal(Buffer.from(secret), 'mfa:' + user.id) : null,
      req?.sessionOrigin || null,
      purpose==='enroll' ? req?.user?.sid || null : null,
    ],
  );
  return token;
}
async function beginMfa(user, client = db, req = null) {
  if (user.mfa_secret) return { mfaRequired: true, challenge: await challenge(client, user, 'login', null, req) };
  const secret = totp.newSecret();
  return {
    mfaRequired: true,
    challenge: await challenge(client, user, 'enroll', secret, req),
    setup: {
      secret,
      uri: `otpauth://totp/${encodeURIComponent('KALIrent:' + user.email)}?secret=${secret}&issuer=KALIrent&algorithm=SHA1&digits=6&period=30`,
    },
  };
}
router.post(
  '/mfa/setup',
  sessions.browserSession,
  authenticateToken,
  limit('mfa-setup', 5, 15 * 60000),
  async (req, res, next) => {
    try {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const user = await require('./security-proofs').grant(client,req,'authenticator-setup',req.body?.grant);
        if(user.mfa_secret)throw Object.assign(new Error('An authenticator is already enabled.'),{status:409});
        const result = await beginMfa(user,client,req);
        await client.query('COMMIT');
        res.json(result);
      } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  '/mfa/verify',
  sessions.browserSession,
  limit('mfa-verify', 30, 15 * 60000, (req) => req.ip),
  async (req, res, next) => {
    const token = req.body?.challenge;
    if (typeof token !== 'string' || !/^[-\w]{43}$/.test(token))
      return res.status(400).json({ message: 'This verification has expired. Sign in again.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const row = (
        await client.query(
          `SELECT c.*,u.public_id,u.email,u.full_name,u.phone_number,u.role,u.is_active,u.account_status,
      u.session_version,u.mfa_secret,u.mfa_recovery_codes,u.mfa_last_counter,u.profile_image,u.owner_onboarding_required,
      u.owner_verification_status,u.email_verified_at,u.owner_application_status,u.onboarding_profile
      FROM auth_challenges c JOIN users u ON u.id=c.user_id WHERE c.token_hash=$1 AND c.used_at IS NULL
      AND c.expires_at>NOW() AND c.attempts<5 AND c.purpose IN ('login','enroll') FOR UPDATE OF c,u`,
          [digest(token)],
        )
      ).rows[0];
      if (
        !row ||
        (row.origin && row.origin!==req.sessionOrigin) ||
        !row.is_active ||
        row.account_status !== 'active' ||
        row.version !== row.session_version ||
        (row.purpose === 'enroll' && row.mfa_secret)
      ) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'This verification has expired. Sign in again.' });
      }
      if (row.session_id) {
        const active=(await client.query(`SELECT s.id FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.origin=$3 AND ${activeSessionSql}`,[row.session_id,row.user_id,req.sessionOrigin])).rowCount;
        if(!active){await client.query('ROLLBACK');return res.status(400).json({message:'Your setup session has expired. Start again.'});}
      }
      const secret = open(
        row.purpose === 'enroll' ? row.secret : row.mfa_secret,
        'mfa:' + row.user_id,
      ).toString();
      const counter = totp.verify(
        secret,
        req.body.code,
        row.purpose === 'enroll' ? -1 : row.mfa_last_counter,
      );
      const codes = row.mfa_recovery_codes || [];
      const recovery =
        typeof req.body.code === 'string' && row.purpose === 'login'
          ? codes.indexOf(digest(req.body.code.trim().toUpperCase()))
          : -1;
      if (counter === null && recovery < 0) {
        await client.query('UPDATE auth_challenges SET attempts=attempts+1 WHERE token_hash=$1', [
          digest(token),
        ]);
        await audit(client, req, 'mfa_failed', row.user_id);
        await client.query('COMMIT');
        return res.status(400).json({
          message:
            'The code is incorrect or has already been used. Try a current code or recovery code.',
        });
      }
      let recoveryCodes;
      if (row.purpose === 'enroll') {
        recoveryCodes = Array.from({ length: 10 }, () =>
          randomBytes(8).toString('hex').toUpperCase(),
        );
        await client.query(
          'UPDATE users SET mfa_secret=$2,mfa_last_counter=$3,mfa_recovery_codes=$4::jsonb WHERE id=$1',
          [row.user_id, row.secret, counter, JSON.stringify(recoveryCodes.map(digest))],
        );
        await audit(client, req, 'mfa_enabled', row.user_id);
        // Enabling a second factor invalidates all prior authenticated devices.
        await client.query(
          'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
          [row.user_id],
        );
      } else if (recovery >= 0) {
        codes.splice(recovery, 1);
        await client.query('UPDATE users SET mfa_recovery_codes=$2::jsonb WHERE id=$1', [
          row.user_id,
          JSON.stringify(codes),
        ]);
        await audit(client, req, 'mfa_recovery_used', row.user_id);
      } else
        await client.query('UPDATE users SET mfa_last_counter=$2 WHERE id=$1', [
          row.user_id,
          counter,
        ]);
      await client.query('UPDATE auth_challenges SET used_at=NOW() WHERE token_hash=$1', [
        digest(token),
      ]);
      const result = await sessions.issue(client, req, res, { ...row, id: row.user_id, mfa_secret: row.purpose === 'enroll' ? row.secret : row.mfa_secret });
      await client.query('COMMIT');
      res.json({ ...result, ...(recoveryCodes ? { recoveryCodes } : {}) });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  },
);
module.exports = { router, beginMfa };

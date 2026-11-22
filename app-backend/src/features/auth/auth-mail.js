const { randomUUID, randomInt } = require('node:crypto');
const { seal, open, digest } = require('../../shared/secret-box');
const { consume } = require('../../shared/persistent-rate-limit');
const { sendMail } = require('./owner-onboarding');
async function enqueue(db, kind, payload, expiresAt = null) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO auth_mail_outbox(id,kind,payload,expires_at)
    VALUES($1,$2,$3,COALESCE($4::timestamptz,NOW()+INTERVAL '10 minutes'))`,
    [id, kind, seal(Buffer.from(JSON.stringify(payload)), 'auth-mail:' + id), expiresAt],
  );
}
async function deliver(db) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const job = (
      await client.query(`SELECT * FROM auth_mail_outbox WHERE delivered_at IS NULL AND attempts<5
      AND expires_at>NOW() AND available_at<=NOW() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1`)
    ).rows[0];
    if (!job) {
      await client.query('COMMIT');
      return false;
    }
    const payload = JSON.parse(open(job.payload, 'auth-mail:' + job.id).toString());
    let sent = true;
    if (job.kind === 'reset') {
      const user = (
        await client.query(
          "SELECT id,email FROM users WHERE lower(email)=$1 AND is_active=TRUE AND account_status='active'",
          [payload.email],
        )
      ).rows[0];
      if (user) {
        // Idempotent across provider retries: never create or invalidate another reset on retry.
        if (job.attempts === 0) {
          await client.query('SELECT pg_advisory_xact_lock($1)', [user.id]);
          await client.query(
            'UPDATE password_resets SET used_at=NOW() WHERE user_id=$1 AND used_at IS NULL',
            [user.id],
          );
          await client.query(
            `INSERT INTO password_resets(user_id,token_hash,otp_hash,expires_at) VALUES($1,$2,$3,$4)`,
            [
              user.id,
              digest(payload.challenge),
              digest(payload.challenge + ':' + payload.code),
              job.expires_at,
            ],
          );
        }
        sent = await sendMail(
          user.email,
          'Your KALIrent password reset code',
          `Your code is ${payload.code}. It expires 10 minutes after the request and can be used once. Never share this code. If you did not request it, ignore this email.`,
          'auth-' + job.id,
        );
      }
    } else if (job.kind === 'registration') {
      const exists =
        (await client.query('SELECT 1 FROM users WHERE lower(email)=$1', [payload.email]))
          .rowCount > 0;
      sent = await sendMail(
        payload.email,
        'Your KALIrent registration request',
        exists
          ? 'A registration was requested for this email. Sign in to your existing account, or use Forgot password. If this was not you, ignore this message.'
          : `Your registration code is ${payload.code}. It expires 10 minutes after the request. Never share this code. If you did not request it, ignore this email.`,
        'auth-' + job.id,
      );
    } else if (job.kind === 'password-change') {
      const pending = (
        await client.query(
          `SELECT c.secret FROM auth_challenges c
        JOIN users u ON u.id=c.user_id JOIN auth_sessions s ON s.id=$3 AND s.user_id=u.id
        WHERE c.token_hash=$1 AND c.purpose='password-change' AND c.user_id=$2 AND c.version=$4
        AND c.used_at IS NULL AND c.attempts<5 AND c.expires_at>NOW() AND u.email=$5
        AND u.session_version=c.version AND ${require('../../shared/session-policy').activeSessionSql}`,
          [
            payload.challengeHash,
            payload.userId,
            payload.sessionId,
            payload.version,
            payload.email,
          ],
        )
      ).rows[0];
      const current = pending?.secret
        ? JSON.parse(open(pending.secret, 'password-change:' + payload.challengeHash).toString())
        : null;
      if (current?.codeHash === payload.codeHash && current.sessionId === payload.sessionId)
        sent = await sendMail(
          payload.email,
          'Confirm your KALIrent password change',
          `Your password change code is ${payload.code}. It expires five minutes after your request and works once. Your password stays unchanged until you confirm this code. Never share it. If you did not request this, do not approve it and contact KALIrent Support.`,
          'auth-' + job.id,
        );
    } else if (job.kind === 'security-code') {
      const pending = (await client.query(`SELECT p.secret FROM auth_proofs p JOIN users u ON u.id=p.user_id
        LEFT JOIN auth_sessions s ON s.id=p.session_id AND s.user_id=u.id
        WHERE p.token_hash=$1 AND p.kind=$2 AND p.used_at IS NULL AND p.attempts<5 AND p.expires_at>NOW()
        AND u.id=$3 AND u.email=$4 AND u.is_active=TRUE AND u.account_status='active' AND p.version=u.session_version
        AND (p.session_id IS NULL OR (${require('../../shared/session-policy').activeSessionSql}))`,
        [payload.challengeHash,payload.kind,payload.userId,payload.email])).rows[0];
      const current = pending && JSON.parse(open(pending.secret,'auth-proof:'+payload.challengeHash).toString());
      if(current?.codeHash===payload.codeHash)sent=await sendMail(payload.email,'Verify your KALIrent identity',
        `Your verification code is ${payload.code}. It expires five minutes after your request and works once. Never share this code. If you did not request it, do not approve it and contact KALIrent Support.`, 'auth-'+job.id);
    } else if (job.kind === 'booking-payment')
      sent = await require('../bookings/reservation-mail').deliverAcceptance(
        client,
        payload,
        'auth-' + job.id,
      );
    else if (job.kind === 'notice')
      sent = await sendMail(payload.email, payload.subject, payload.text, 'auth-' + job.id);
    await client.query(
      `UPDATE auth_mail_outbox SET attempts=attempts+1,delivered_at=CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
      available_at=NOW()+INTERVAL '30 seconds',payload=CASE WHEN $2::boolean THEN '' ELSE payload END WHERE id=$1`,
      [job.id, sent],
    );
    await client.query('COMMIT');
    if (!sent) void require('../../shared/system-logger').error('auth_mail_failed');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
function start(db) {
  let nextLogCleanup = 0;
  let busy = false,
    stopped = false;
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      for (let i = 0; i < 10 && !stopped; i++) if (!(await deliver(db))) break;
      await db.query("DELETE FROM auth_rate_limits WHERE expires_at<NOW()-INTERVAL '1 day'");
      await db.query('DELETE FROM auth_mail_outbox WHERE expires_at<NOW()');
      await db.query('DELETE FROM auth_registrations WHERE expires_at<NOW()');
      await db.query('DELETE FROM auth_challenges WHERE expires_at<NOW()');
      await db.query('DELETE FROM auth_proofs WHERE expires_at<NOW()');
      await db.query("DELETE FROM auth_events WHERE created_at<NOW()-INTERVAL '90 days'");
      if (Date.now() >= nextLogCleanup) {
        await require('../../shared/system-logger').cleanup(db);
        nextLogCleanup = Date.now() + 86400000;
      }
      await db.query("DELETE FROM auth_sessions WHERE expires_at<NOW()-INTERVAL '30 days'");
    } catch {
      void require('../../shared/system-logger').error('auth_mail_failed');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, 2000);
  timer.unref();
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
async function requestReset(db, email, challenge) {
  // Same persistent work and public response whether the account exists or not.
  if (!(await consume(db, 'reset-email', email, 3, 15 * 60000)).allowed) return;
  await enqueue(db, 'reset', {
    email,
    challenge,
    code: String(randomInt(0, 1000000)).padStart(6, '0'),
  });
}
module.exports = { enqueue, deliver, start, requestReset };

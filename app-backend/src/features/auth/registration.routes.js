const express = require('express');
const { randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const db = require('../../config/database');
const { signupThrottle } = require('../../shared/auth-throttle');
const { limit, consume, audit } = require('../../shared/persistent-rate-limit');
const { digest, seal, open } = require('../../shared/secret-box');
const { createPasswordHash, passwordProblem } = require('../../shared/passwords');
const { validEmail, mailConfigured } = require('../invitations/invitation-mail');
const { enqueue } = require('./auth-mail');
const sessions = require('./sessions');
const router = express.Router();
const legalPolicy = require('../legal/legal-policy');
async function requestRegistration(req, res, next) {
  const body = req.body || {},
    email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = req.path === '/owner-onboarding/register' ? 'owner' : body.role || 'tenant';
  if (
    typeof body.fullName !== 'string' ||
    body.fullName.trim().length < 2 ||
    body.fullName.length > 120 ||
    !validEmail(email) ||
    !['owner', 'tenant', 'guest'].includes(role) ||
    typeof body.phoneNumber !== 'string' ||
    !/^(09\d{9}|\+639\d{9})$/.test(body.phoneNumber.replace(/[\s-]/g, ''))
  )
    return res
      .status(400)
      .json({ message: 'Enter a valid name, email, Philippine mobile number and account type.' });
  const problem = passwordProblem(body.password, { email, fullName: body.fullName });
  if (problem) return res.status(400).json({ message: problem });
  try {
    const managerInvite = body.managerInvitation !== undefined
      ? await require('../property-team/manager-invitation').invitation(db, { token: body.managerInvitation, email }) : null;
    if (managerInvite && role !== 'owner') throw Object.assign(new Error('Use the invited manager registration form.'), { status: 400 });
    const legal = legalPolicy.validateAcknowledgment(body.legal);
    const acknowledgedAt = new Date().toISOString();
    if (!mailConfigured())
      return res.status(503).json({
        message: 'Email verification is temporarily unavailable. Please try again later.',
      });
    const hash = await createPasswordHash(body.password, { email, fullName: body.fullName });
    const challenge = randomBytes(32).toString('base64url'),
      code = String(randomInt(0, 1000000)).padStart(6, '0');
    if ((await consume(db, 'register-email', email, 3, 15 * 60000)).allowed) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO auth_registrations(token_hash,email,code_hash,payload,expires_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes')`,
          [
            digest(challenge),
            email,
            digest(challenge + ':' + code),
            seal(
              Buffer.from(
                JSON.stringify({
                  fullName: body.fullName.trim(),
                  phoneNumber: body.phoneNumber.replace(/[\s-]/g, ''),
                  role,
                  managerInvitationId: managerInvite?.id,
                  hash,
                  legal,
                  acknowledgedAt,
                }),
              ),
              'registration:' + digest(challenge),
            ),
          ],
        );
        await enqueue(client, 'registration', { email, code });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    res.status(202).json({
      challenge,
      message:
        'If registration can continue, a verification code will be emailed to you. Otherwise, sign in or reset your password. Codes expire after 10 minutes.',
    });
  } catch (error) {
    next(error);
  }
}
router.post(['/signup', '/owner-onboarding/register'], signupThrottle, requestRegistration);
router.post(
  '/verify-registration',
  sessions.browserSession,
  limit('registration-code', 30, 15 * 60000, (req) => req.ip),
  async (req, res, next) => {
    const { challenge, code } = req.body || {};
    if (
      typeof challenge !== 'string' ||
      !/^[-\w]{43}$/.test(challenge) ||
      typeof code !== 'string' ||
      !/^\d{6}$/.test(code)
    )
      return res.status(400).json({ message: 'Enter the six-digit code from your email.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const key = digest(challenge),
        pending = (
          await client.query(
            `SELECT * FROM auth_registrations WHERE token_hash=$1 AND used_at IS NULL AND attempts<5 AND expires_at>NOW() FOR UPDATE`,
            [key],
          )
        ).rows[0];
      if (!pending) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message:
            'The code is incorrect, expired, or already used. Request a new registration code.',
        });
      }
      if (
        !timingSafeEqual(
          Buffer.from(pending.code_hash, 'hex'),
          Buffer.from(digest(challenge + ':' + code), 'hex'),
        )
      ) {
        await client.query(
          'UPDATE auth_registrations SET attempts=attempts+1 WHERE token_hash=$1',
          [key],
        );
        await client.query('COMMIT');
        return res
          .status(400)
          .json({ message: 'The code is incorrect, expired, or already used.' });
      }
      const data = JSON.parse(open(pending.payload, 'registration:' + key).toString());
      const versions = legalPolicy.validateAcknowledgment({
        ...data.legal,
        privacyAcknowledged: true,
        termsAccepted: true,
      });
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended(lower($1),0))', [
        pending.email,
      ]);
      const managerInvite = data.managerInvitationId
        ? await require('../property-team/manager-invitation').invitation(client, { invitationId: data.managerInvitationId, email: pending.email, lock: true }) : null;
      const user = (
        await client.query(
          `INSERT INTO users(full_name,email,password_hash,phone_number,role,owner_verification_status,owner_onboarding_required,owner_application_status,email_verified_at,onboarding_profile)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW(),$9::jsonb) ON CONFLICT(email) DO NOTHING RETURNING *`,
          [
            data.fullName,
            pending.email,
            data.hash,
            data.phoneNumber,
            data.role,
            data.role === 'owner' ? 'pending' : 'not_required',
            data.role === 'owner',
            data.role === 'owner' ? 'draft' : null,
            JSON.stringify(managerInvite ? { applicantType: 'manager', managerInvitationId: managerInvite.id } : {}),
          ],
        )
      ).rows[0];
      await client.query(
        "UPDATE auth_registrations SET used_at=NOW(),payload='' WHERE token_hash=$1",
        [key],
      );
      if (!user) {
        await client.query('COMMIT');
        return res.status(400).json({
          message: 'Registration could not be completed. Sign in or reset your password.',
        });
      }
      await legalPolicy.recordAcknowledgment(
        client,
        user.id,
        versions,
        'registration',
        data.acknowledgedAt,
      );
      const result = await sessions.issue(client, req, res, user);
      await audit(client, req, 'registration_verified', user.id);
      const profileSetupToken = require('../images/profile-photo').issueProfileSetupToken(user);
      await client.query('COMMIT');
      res.status(201).json({ ...result, profileSetupToken });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  },
);
module.exports = router;

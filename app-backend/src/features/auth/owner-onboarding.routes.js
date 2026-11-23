const express = require('express');
const db = require('../../config/database');
const { passwordProblem, createPasswordHash } = require('../../shared/passwords');
const { authenticateToken, createAccessToken } = require('../../shared/auth');
const { signupThrottle } = require('../../shared/auth-throttle');
const { rateLimit, validEmail, mailConfigured } = require('../invitations/invitation-mail');
const { limit: persistentLimit } = require('../../shared/persistent-rate-limit');
const {
  fail,
  digest,
  safeUser,
  documentBytes,
  sendMail,
  event,
  randomBytes,
  randomInt,
  timingSafeEqual,
} = require('./owner-onboarding');
const router = express.Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticateToken);
// This route also serves document previews to authenticated administrators.
router.get('/documents/:id', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return res.sendStatus(404);
  try {
    const row = (
      await db.query(
        'SELECT user_id,image_data FROM owner_application_documents WHERE id=$1 AND (user_id=$2 OR $3::boolean)',
        [req.params.id, req.user.sub, req.user.role === 'admin'],
      )
    ).rows[0];
    if (!row) return res.status(404).json({ message: 'Document not found.' });
    res
      .set({
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="verification.webp"',
      })
      .send(row.image_data);
  } catch (error) {
    next(error);
  }
});
router.use(async (req, res, next) => {
  try {
    const user = (
      await db.query("SELECT * FROM users WHERE id=$1 AND role='owner' AND is_active=TRUE", [
        req.user.sub,
      ])
    ).rows[0];
    if (!user) throw fail(403, 'An active owner account is required.');
    req.ownerApplication = user;
    next();
  } catch (error) {
    next(error);
  }
});
const profileUpload = require('multer')({
  storage: require('multer').memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 },
});
router.post(
  '/profile-photo',
  rateLimit(12, 15 * 60 * 1000),
  (req, res, next) =>
    profileUpload.single('image')(req, res, (error) =>
      error
        ? res
            .status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
            .json({ message: 'Upload one JPG, PNG or WebP image up to 5 MB.' })
        : next(),
    ),
  async (req, res, next) => {
    try {
      if (!req.file) throw fail(400, 'Choose a profile photo first.');
      res
        .status(201)
        .json(
          await require('../images/profile-photo').saveProfilePhoto(db, req.user.sub, req.file),
        );
    } catch (error) {
      next(error);
    }
  },
);
router.get('/', async (req, res, next) => {
  try {
    const user = req.ownerApplication;
    const documents = (
      await db.query(
        'SELECT id,kind,created_at FROM owner_application_documents WHERE user_id=$1 ORDER BY id',
        [user.id],
      )
    ).rows;
    const history = (
      await db.query(
        'SELECT status,reason,created_at FROM owner_application_events WHERE user_id=$1 ORDER BY id DESC LIMIT 20',
        [user.id],
      )
    ).rows;
    const identityConsent = (await require('../legal/legal-policy').read(db, user.id)).find(
      (row) =>
        row.document_kind === 'owner_identity_verification' &&
        row.document_version === require('../legal/legal-policy').IDENTITY_VERSION,
    );
    res.json({
      user: safeUser(user),
      status: user.owner_application_status || user.owner_verification_status,
      version: user.owner_application_version,
      reason: user.owner_review_reason,
      applicantType: user.onboarding_profile?.applicantType || 'owner',
      identityConsent: identityConsent
        ? {
            version: identityConsent.document_version,
            acknowledgedAt: identityConsent.acknowledged_at,
          }
        : null,
      submittedAt: user.owner_submitted_at,
      reviewedAt: user.owner_reviewed_at,
      documents: documents.map((d) => ({
        ...d,
        url: '/api/auth/owner-onboarding/documents/' + d.id,
      })),
      history,
    });
  } catch (error) {
    next(error);
  }
});
router.post(
  '/email/request',
  persistentLimit('owner-email-request', 10, 60 * 60 * 1000),
  async (req, res, next) => {
    if (req.ownerApplication.email_verified_at)
      return res.json({ verified: true, message: 'Your email is already verified.' });
    if (!mailConfigured())
      return res.status(503).json({
        message:
          'Email delivery is not configured. Please contact Support; your account has been saved.',
      });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.sub]);
      const previous = (
        await client.query('SELECT requested_at FROM owner_email_verifications WHERE user_id=$1', [
          req.user.sub,
        ])
      ).rows[0];
      const remaining = previous
        ? Math.ceil((new Date(previous.requested_at).getTime() + 60000 - Date.now()) / 1000)
        : 0;
      if (remaining > 0) {
        await client.query('ROLLBACK');
        res.set('Retry-After', String(remaining));
        return res
          .status(429)
          .json({ message: 'Please wait before requesting another code.', retryAfter: remaining });
      }
      const challenge = randomBytes(32).toString('base64url'),
        code = String(randomInt(0, 1000000)).padStart(6, '0');
      await client.query(
        `INSERT INTO owner_email_verifications(user_id,challenge_hash,otp_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes')
      ON CONFLICT(user_id) DO UPDATE SET challenge_hash=EXCLUDED.challenge_hash,otp_hash=EXCLUDED.otp_hash,expires_at=EXCLUDED.expires_at,requested_at=NOW(),attempts=0,used_at=NULL`,
        [req.user.sub, digest(challenge), digest(challenge + ':' + code)],
      );
      await client.query('COMMIT');
      const sent = await sendMail(
        req.ownerApplication.email,
        'Verify your KALIrent owner email',
        `Your owner registration code is: ${code}\n\nEnter this code in KALIrent. It expires in 10 minutes and can be used once. Never share it. If you did not request this, you can ignore this email.`,
      );
      if (!sent) {
        await db.query(
          'UPDATE owner_email_verifications SET used_at=NOW() WHERE user_id=$1 AND challenge_hash=$2',
          [req.user.sub, digest(challenge)],
        );
        return res.status(503).json({
          message:
            'We could not deliver the code. Check your email address or contact Support, then try again in one minute.',
          retryAfter: 60,
        });
      }
      res.json({
        challenge,
        retryAfter: 60,
        expiresIn: 600,
        message: 'A six-digit code was sent to your email.',
      });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      next(error);
    } finally {
      client?.release();
    }
  },
);
router.post(
  '/email/verify',
  persistentLimit('owner-email-verify', 30, 15 * 60 * 1000),
  async (req, res, next) => {
    const { challenge, code } = req.body || {};
    if (
      typeof challenge !== 'string' ||
      !/^[\w-]{43}$/.test(challenge) ||
      typeof code !== 'string' ||
      !/^\d{6}$/.test(code)
    )
      return res.status(400).json({ message: 'Enter the six-digit code from your latest email.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const row = (
        await client.query(
          `SELECT * FROM owner_email_verifications WHERE user_id=$1 AND challenge_hash=$2 AND used_at IS NULL AND attempts<5 AND expires_at>NOW() FOR UPDATE`,
          [req.user.sub, digest(challenge)],
        )
      ).rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return res
          .status(400)
          .json({ message: 'This code has expired or was used. Request a new code.' });
      }
      const expected = Buffer.from(row.otp_hash, 'hex'),
        supplied = Buffer.from(digest(challenge + ':' + code), 'hex');
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
        await client.query(
          'UPDATE owner_email_verifications SET attempts=attempts+1,used_at=CASE WHEN attempts>=4 THEN NOW() ELSE NULL END WHERE user_id=$1',
          [req.user.sub],
        );
        await client.query('COMMIT');
        return res
          .status(400)
          .json({ message: 'Incorrect code. After five attempts, request a new code.' });
      }
      await client.query('UPDATE owner_email_verifications SET used_at=NOW() WHERE user_id=$1', [
        req.user.sub,
      ]);
      await client.query('UPDATE users SET email_verified_at=NOW() WHERE id=$1', [req.user.sub]);
      await client.query('COMMIT');
      res.json({ message: 'Email verified.' });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  },
);
router.put('/', rateLimit(30, 60 * 60 * 1000), async (req, res, next) => {
  const { version, applicantType, documents = {}, submit = false, accepted } = req.body || {};
  if (
    !Number.isSafeInteger(version) ||
    !['owner', 'manager'].includes(applicantType) ||
    typeof submit !== 'boolean' ||
    !documents ||
    Array.isArray(documents) ||
    typeof documents !== 'object' ||
    Object.keys(documents).some((k) => !['government_id', 'authorization'].includes(k))
  )
    return res.status(400).json({ message: 'Choose your applicant type and valid documents.' });
  let client;
  try {
    const needsIdentityConsent = submit || Object.values(documents).some((value) => value !== null);
    if (needsIdentityConsent) require('../legal/legal-policy').validateIdentityConsent(req.body);
    const prepared = {};
    for (const [kind, value] of Object.entries(documents))
      prepared[kind] = value === null ? null : await documentBytes(value);
    client = await db.connect();
    await client.query('BEGIN');
    const user = (await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [req.user.sub]))
      .rows[0];
    if (applicantType !== (user.onboarding_profile?.applicantType || 'owner'))
      throw fail(403, 'Manager verification starts from a property owner invitation. Your application type cannot be changed in this form.');
    if (!user.email_verified_at)
      throw fail(403, 'Verify your email before uploading identity documents.');
    if (
      !['draft', 'changes_requested'].includes(
        user.owner_application_status || user.owner_verification_status,
      )
    )
      throw fail(
        409,
        'This application is being reviewed or has a final decision. Contact Support for help.',
      );
    if (user.owner_application_version !== version)
      throw fail(409, 'Your application changed in another window. Reload it before saving.');
    if (needsIdentityConsent) {
      const policy = require('../legal/legal-policy');
      await policy.record(
        client,
        user.id,
        'owner_identity_verification',
        policy.IDENTITY_VERSION,
        'owner_onboarding',
      );
    }
    for (const [kind, bytes] of Object.entries(prepared)) {
      if (bytes === null)
        await client.query('DELETE FROM owner_application_documents WHERE user_id=$1 AND kind=$2', [
          user.id,
          kind,
        ]);
      else
        await client.query(
          'INSERT INTO owner_application_documents(user_id,kind,image_data) VALUES($1,$2,$3) ON CONFLICT(user_id,kind) DO UPDATE SET image_data=EXCLUDED.image_data,created_at=NOW()',
          [user.id, kind, bytes],
        );
    }
    if (applicantType === 'owner')
      await client.query(
        "DELETE FROM owner_application_documents WHERE user_id=$1 AND kind='authorization'",
        [user.id],
      );
    const saved = (
      await client.query('SELECT kind FROM owner_application_documents WHERE user_id=$1', [user.id])
    ).rows.map((d) => d.kind);
    if (
      submit &&
      (accepted !== true ||
        !saved.includes('government_id') ||
        (applicantType === 'manager' && !saved.includes('authorization')))
    )
      throw fail(
        400,
        'Upload your ID, authorization if you are a manager, and confirm your information is accurate.',
      );
    const updated = (
      await client.query(
        `UPDATE users SET onboarding_profile=COALESCE(onboarding_profile,'{}'::jsonb) || jsonb_build_object('applicantType',$2::text,'acceptedAt',CASE WHEN $3::boolean THEN NOW()::text ELSE onboarding_profile->>'acceptedAt' END),owner_application_status=CASE WHEN $3::boolean THEN 'pending' ELSE owner_application_status END,
      owner_onboarding_required=TRUE,owner_verification_status='pending',owner_application_version=owner_application_version+1,owner_submitted_at=CASE WHEN $3::boolean THEN NOW() ELSE owner_submitted_at END WHERE id=$1 RETURNING *`,
        [user.id, applicantType, submit],
      )
    ).rows[0];
    if (submit)
      await event(
        client,
        updated,
        user.id,
        'pending',
        'Application submitted for identity review.',
      );
    await client.query('COMMIT');
    res.json({
      message: submit ? 'Application submitted. You can track its status here.' : 'Draft saved.',
      version: updated.owner_application_version,
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
});
module.exports = router;

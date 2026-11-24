const express = require('express');
const db = require('../../config/database');
const { accountTypeSql } = require('../../shared/account-type');
const {
  passwordProblem,
  createPasswordHash,
  verifyPassword,
  hashPassword,
} = require('../../shared/passwords');
const { ROLE_PERMISSIONS, createAccessToken, authenticateToken } = require('../../shared/auth');

const router = express.Router();
const { loginThrottle, signupThrottle } = require('../../shared/auth-throttle');
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(require('./registration.routes'));
router.use(require('./session.routes').router);
router.use(require('./security-verification.routes'));
router.use(require('./password-change.routes'));
router.use(require('./password-recovery.routes'));
router.use(require('./registration-photo.routes'));
router.use('/owner-onboarding', require('./owner-onboarding.routes'));
router.use('/tenant-invitations', require('../invitations/tenant-invitations.routes'));
const PUBLIC_SIGNUP_ROLES = ['guest', 'tenant', 'owner'];

// POST /api/auth/login
router.post('/login', require('./sessions').browserSession, loginThrottle, async (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (
    !normalizedEmail ||
    typeof password !== 'string' ||
    !password ||
    Buffer.byteLength(password) > 4096
  )
    return res.status(400).json({ message: 'email and password are required.' });

  try {
    const result = await db.query(
      `SELECT id, public_id, full_name, email, password_hash, phone_number, role, ${accountTypeSql}, is_active, account_status, owner_verification_status,session_version,profile_image,owner_onboarding_required,email_verified_at,owner_application_status,mfa_secret FROM users WHERE lower(email) = $1`,
      [normalizedEmail],
    );
    const user = result.rows[0];
    const verification = await verifyPassword(password, user?.password_hash);
    if (!verification.matches || !user.is_active || user.account_status !== 'active') {
      await require('../../shared/persistent-rate-limit').audit(
        db,
        req,
        'login_failed',
        null,
        normalizedEmail,
      );
      await require('./login-protection').failed(db, normalizedEmail);
      return res.status(401).json({ message: 'Invalid email or password.' });
    }
    if (verification.needsRehash) {
      const upgraded = await hashPassword(password);
      const result = await db.query(
        'UPDATE users SET password_hash=$2 WHERE id=$1 AND password_hash=$3 AND session_version=$4 RETURNING id',
        [user.id, upgraded, user.password_hash, Number(user.session_version || 0)],
      );
      if (!result.rowCount)
        return res
          .status(401)
          .json({ message: 'Your account changed while signing in. Please sign in again.' });
    }

    if (user.role === 'admin' || user.mfa_secret)
      return res.json(await require('./session.routes').beginMfa(user,db,req));
    if (await require('./login-protection').risky(db, normalizedEmail)) {
      const check = await require('./login-protection').beginEmail(db,req,user,'login-email');
      return res.json({...check,emailRequired:true,message:'For your security, enter the code sent to your email.'});
    }
    return res.json(await require('./sessions').issue(db, req, res, user));
  } catch (error) {
    console.error('Login error:', error.message);
    if(error.retryAfter)res.set('Retry-After',String(error.retryAfter));
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to log in.',...(error.retryAfter ? {retryAfter:error.retryAfter}: {}) });
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, public_id, full_name, email, phone_number, role, ${accountTypeSql}, is_active, account_status, owner_verification_status, created_at,profile_image,owner_onboarding_required,email_verified_at,owner_application_status,(mfa_secret IS NOT NULL) AS mfa_enabled FROM users WHERE id = $1`,
      [req.user.sub],
    );
    const user = result.rows[0];
    if (!user || !user.is_active || user.account_status === 'pending_invitation')
      return res.status(401).json({ message: 'Account is unavailable.' });
    return res.json({
      user,
      permissions: require('./owner-onboarding').restricted(user)
        ? []
        : ROLE_PERMISSIONS[user.role],
    });
  } catch (error) {
    console.error('Current user error:', error.message);
    return res.status(500).json({ message: 'Unable to fetch account.' });
  }
});

// GET /api/auth/permissions
router.get('/permissions', authenticateToken, (req, res) => {
  res.json({
    role: req.user.role,
    permissions:
      req.sessionUser && require('./owner-onboarding').restricted(req.sessionUser)
        ? []
        : ROLE_PERMISSIONS[req.user.role] || [],
  });
});

module.exports = router;

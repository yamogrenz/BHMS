const express = require('express');
const { passwordProblem, verifyPassword } = require('../../shared/passwords');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, isAdmin } = require('../../shared/http-helpers');
const router = express.Router();
const { pagedQuery } = require('../../shared/paged-query');
const { userParam } = require('../../shared/public-user-id');
const { accountTypeSql } = require('../../shared/account-type');
const passwordChangeLimit = require('../../shared/persistent-rate-limit').limit('password-change',5,15*60000);
router.use('/owner-verifications', require('./owner-verifications.routes.js'));
router.use(require('./user-deletions.routes.js').router);

router.get('/', authenticateToken, authorize('users:manage'), async (req, res) => {
  try {
    res.json(
      await pagedQuery(
        db,
        `SELECT id, public_id, full_name, email, phone_number, role, ${accountTypeSql}, is_active, owner_verification_status, mobile_verification_status, profile_image,created_at,owner_onboarding_required,owner_application_status,owner_application_version,email_verified_at,
          (CASE WHEN government_id_image IS NULL THEN 0 ELSE 1 END + jsonb_array_length(COALESCE(business_documents,'[]'::jsonb)) + (SELECT count(*)::int FROM owner_application_documents d WHERE d.user_id=users.id)) AS document_count
          FROM users ORDER BY created_at DESC,id DESC`,
        [],
        req.query,
      ),
    );
  } catch (error) {
    res.status(error.status || 500).json({ message: error.message });
  }
});

router.get('/:id', authenticateToken, userParam(db, { selfOnly:true }), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid user id.' });
  if (!isAdmin(req.user) && id !== Number(req.user.sub))
    return res.status(403).json({ message: 'You can only view your own profile.' });
  try {
    const result = await db.query(
      `SELECT id, public_id, full_name, email, phone_number, role, ${accountTypeSql}, is_active, owner_verification_status,created_at,owner_onboarding_required,owner_application_status,owner_application_version,email_verified_at${isAdmin(req.user) ? ',permit_image,government_id_image,business_documents,onboarding_profile,profile_image,owner_review_reason,owner_submitted_at,owner_reviewed_at' : ''} FROM users WHERE id=$1`,
      [id],
    );
    if (!result.rowCount) return res.status(404).json({ message: 'User not found.' });
    const user = result.rows[0];
    if (isAdmin(req.user) && user.role === 'owner' && user.owner_onboarding_required) {
      user.application_documents = (
        await db.query(
          'SELECT id,kind,created_at FROM owner_application_documents WHERE user_id=$1 ORDER BY id',
          [id],
        )
      ).rows.map((d) => ({ ...d, url: '/api/auth/owner-onboarding/documents/' + d.id }));
      user.application_history = (
        await db.query(
          'SELECT status,reason,created_at FROM owner_application_events WHERE user_id=$1 ORDER BY id DESC LIMIT 20',
          [id],
        )
      ).rows;
    }
    res.set('Cache-Control', 'no-store').json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.put(
  '/:id',
  authenticateToken,
  userParam(db, { selfOnly:true }),
  (req, res, next) =>
    req.body?.password !== undefined ? passwordChangeLimit(req, res, next) : next(),
  async (req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid user id.' });
    const admin = isAdmin(req.user);
    if (!admin && id !== Number(req.user.sub))
      return res.status(403).json({ message: 'You can only update your own profile.' });
    const { fullName, phoneNumber, password, role, isActive, verificationStatus } = req.body;
    if (verificationStatus !== undefined)
      return res
        .status(400)
        .json({ message: 'Review owner applications through the owner verification form.' });
    if (password !== undefined) {
      const problem = passwordProblem(password, { fullName });
      if (problem) return res.status(400).json({ message: problem });
    }
    if (
      !admin &&
      (role !== undefined || isActive !== undefined || verificationStatus !== undefined)
    )
      return res.status(403).json({ message: 'Only an admin can change roles or account status.' });
    try {
      let current;
      if (password !== undefined) {
        if (id !== Number(req.user.sub)) return res.status(403).json({message:'Use password recovery. Administrators cannot choose another user\'s password.'});
        current=(await db.query('SELECT password_hash,session_version,full_name,email FROM users WHERE id=$1',[id])).rows[0];
        if (!(await verifyPassword(req.body.currentPassword,current?.password_hash)).matches)
          return res.status(403).json({code:'CURRENT_PASSWORD_INVALID',message:'Current password is incorrect. Try again.'});
        return res.status(409).json({code:'PASSWORD_CHANGE_OTP_REQUIRED',message:'Verify the email code in Account security before changing your password.'});
      }
      const passwordHash = null;
      const result = await db.query(
        `UPDATE users SET session_version=session_version+CASE WHEN $3::text IS NOT NULL OR ($4 AND ($5::text IS NOT NULL AND $5<>role OR $6::boolean IS NOT NULL AND $6<>is_active OR $7::text IS NOT NULL AND $7<>owner_verification_status)) THEN 1 ELSE 0 END,
      password_changed_at=CASE WHEN $3::text IS NOT NULL THEN NOW() ELSE password_changed_at END,
      full_name=COALESCE($1,full_name),phone_number=COALESCE($2,phone_number),password_hash=COALESCE($3,password_hash),role=CASE WHEN $4 THEN COALESCE($5,role) ELSE role END,is_active=CASE WHEN $4 THEN COALESCE($6,is_active) ELSE is_active END,owner_verification_status=CASE WHEN $4 THEN COALESCE($7,owner_verification_status) ELSE owner_verification_status END WHERE id=$8 AND ($9::integer IS NULL OR session_version=$9) RETURNING id,public_id,full_name,email,phone_number,role,is_active,owner_verification_status,created_at`,
        [fullName, phoneNumber, passwordHash, admin, role, isActive, verificationStatus, id,current?.session_version??null],
      );
      if (!result.rowCount) return res.status(404).json({ message: 'User not found.' });
      if(passwordHash)await require('../../shared/persistent-rate-limit').audit(db,req,'password_changed',id);
      res.json(result.rows[0]);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      res.status(500).json({ message: error.message });
    }
  },
);

module.exports = router;

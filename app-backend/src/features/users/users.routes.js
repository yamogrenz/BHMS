const express = require('express');
const { authenticateToken, authorize, bcrypt } = require('../../shared/auth');
const { db, idParam, isAdmin } = require('../../shared/http-helpers');
const router = express.Router();
router.use('/owner-verifications',require('./owner-verifications.routes.js'));
router.use(require('./user-deletions.routes.js').router);

router.get('/', authenticateToken, authorize('users:manage'), async (req, res) => {
  try {
    res.json(
      (
        await db.query(
          'SELECT id, full_name, email, phone_number, role, is_active, owner_verification_status, mobile_verification_status, profile_image, permit_image, government_id_image, business_documents, onboarding_profile, created_at FROM users ORDER BY created_at DESC',
        )
      ).rows,
    );
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid user id.' });
  if (!isAdmin(req.user) && id !== Number(req.user.sub))
    return res.status(403).json({ message: 'You can only view your own profile.' });
  try {
    const result = await db.query(
      'SELECT id, full_name, email, phone_number, role, is_active, owner_verification_status, created_at FROM users WHERE id=$1',
      [id],
    );
    if (!result.rowCount) return res.status(404).json({ message: 'User not found.' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.put('/:id', authenticateToken, async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid user id.' });
  const admin = isAdmin(req.user);
  if (!admin && id !== Number(req.user.sub))
    return res.status(403).json({ message: 'You can only update your own profile.' });
  const { fullName, phoneNumber, password, role, isActive, verificationStatus } = req.body;
  if (!admin && (role !== undefined || isActive !== undefined || verificationStatus !== undefined))
    return res.status(403).json({ message: 'Only an admin can change roles or account status.' });
  try {
    const passwordHash = password ? await bcrypt.hash(password, 12) : null;
    const result = await db.query(
      `UPDATE users SET full_name=COALESCE($1,full_name),phone_number=COALESCE($2,phone_number),password_hash=COALESCE($3,password_hash),role=CASE WHEN $4 THEN COALESCE($5,role) ELSE role END,is_active=CASE WHEN $4 THEN COALESCE($6,is_active) ELSE is_active END,owner_verification_status=CASE WHEN $4 THEN COALESCE($7,owner_verification_status) ELSE owner_verification_status END WHERE id=$8 RETURNING id,full_name,email,phone_number,role,is_active,owner_verification_status,created_at`,
      [fullName, phoneNumber, passwordHash, admin, role, isActive, verificationStatus, id],
    );
    if (!result.rowCount) return res.status(404).json({ message: 'User not found.' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;

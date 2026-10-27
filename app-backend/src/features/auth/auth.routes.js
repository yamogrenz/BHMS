const express = require('express');
const db = require('../../config/database');
const { ROLE_PERMISSIONS, bcrypt, createAccessToken, authenticateToken } = require('../../shared/auth');

const router = express.Router();
router.use('/tenant-invitations', require('../invitations/tenant-invitations.routes'));
const PUBLIC_SIGNUP_ROLES = ['guest', 'tenant', 'owner'];

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  const {
    fullName,
    email,
    password,
    phoneNumber,
    role = 'guest',
    permitImage,
    governmentIdImage,
    businessDocuments = [],
    onboardingProfile = {},
  } = req.body;
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const normalizedRole = typeof role === 'string' ? role.toLowerCase() : '';

  if (!fullName?.trim() || !normalizedEmail || !password)
    return res.status(400).json({ message: 'fullName, email, and password are required.' });
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail))
    return res.status(400).json({ message: 'A valid email address is required.' });
  if (password.length < 8)
    return res.status(400).json({ message: 'Password must be at least 8 characters.' });
  if (!PUBLIC_SIGNUP_ROLES.includes(normalizedRole))
    return res
      .status(403)
      .json({ message: 'Only guest, tenant, or owner accounts can be registered here.' });
  if (normalizedRole === 'owner' && !permitImage)
    return res
      .status(400)
      .json({ message: 'A business permit image is required for owner registration.' });
  if (permitImage && (!permitImage.startsWith('data:image/') || permitImage.length > 7_000_000))
    return res.status(400).json({ message: 'Permit must be an image smaller than 5 MB.' });
  const validImage = (image) =>
    typeof image === 'string' && image.startsWith('data:image/') && image.length <= 7_000_000;
  if (normalizedRole === 'owner' && !validImage(governmentIdImage))
    return res.status(400).json({ message: 'A valid government-issued ID image is required.' });
  if (
    normalizedRole === 'owner' &&
    (!Array.isArray(businessDocuments) ||
      businessDocuments.length === 0 ||
      businessDocuments.length > 5 ||
      businessDocuments.some((image) => !validImage(image)))
  )
    return res.status(400).json({
      message: 'Upload 1–5 valid business or property documents, each smaller than 5 MB.',
    });

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `INSERT INTO users (full_name, email, password_hash, phone_number, role, permit_image, government_id_image, business_documents, onboarding_profile, owner_verification_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, full_name, email, phone_number, role, owner_verification_status, mobile_verification_status, created_at`,
      [
        fullName.trim(),
        normalizedEmail,
        passwordHash,
        phoneNumber?.trim() || null,
        normalizedRole,
        permitImage || businessDocuments[0] || null,
        governmentIdImage || null,
        JSON.stringify(businessDocuments),
        JSON.stringify(onboardingProfile),
        normalizedRole === 'owner' ? 'pending' : 'not_required',
      ],
    );
    const user = result.rows[0];
    if (normalizedRole === 'owner') {
      const documents = [governmentIdImage, ...businessDocuments].filter(Boolean);
      for (const [index, image] of documents.entries()) {
        await db.query(
          `INSERT INTO images(owner_id,image_type,file_url,original_name,mime_type)
           SELECT $1,'permit',$2,$3,'image/*'
           WHERE NOT EXISTS (SELECT 1 FROM images WHERE owner_id=$1 AND file_url=$2)`,
          [user.id, image, index === 0 ? 'government-id' : 'business-document'],
        );
      }
    }
    if (normalizedRole === 'owner') {
      return res.status(202).json({
        message:
          'Owner registration submitted. An administrator must approve your permit before you can log in.',
        user,
        ownerVerificationStatus: 'pending',
      });
    }
    return res.status(201).json({
      user,
      accessToken: createAccessToken(user),
      permissions: ROLE_PERMISSIONS[user.role],
    });
  } catch (error) {
    if (error.code === '23505')
      return res.status(409).json({ message: 'An account with this email already exists.' });
    console.error('Signup error:', error.message);
    return res.status(500).json({ message: 'Unable to create account.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail || !password)
    return res.status(400).json({ message: 'email and password are required.' });

  try {
    const result = await db.query(
      `SELECT id, full_name, email, password_hash, phone_number, role, is_active, account_status, owner_verification_status FROM users WHERE lower(email) = $1`,
      [normalizedEmail],
    );
    const user = result.rows[0];
    const passwordMatches = user && (await bcrypt.compare(password, user.password_hash));
    if (!passwordMatches) return res.status(401).json({ message: 'Invalid email or password.' });
    if (user.account_status === 'pending_invitation') return res.status(403).json({message:'Use the invitation in your email to finish creating your tenant account.'});
    if (!user.is_active) return res.status(403).json({ message: 'This account is inactive.' });
    if (user.role === 'owner' && user.owner_verification_status !== 'approved')
      return res.status(403).json({
        message: `Owner account is ${user.owner_verification_status}. Please wait for administrator approval.`,
      });

    const safeUser = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      phone_number: user.phone_number,
      role: user.role,
      owner_verification_status: user.owner_verification_status,
    };
    return res.json({
      user: safeUser,
      accessToken: createAccessToken(safeUser),
      permissions: ROLE_PERMISSIONS[safeUser.role],
    });
  } catch (error) {
    console.error('Login error:', error.message);
    return res.status(500).json({ message: 'Unable to log in.' });
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, full_name, email, phone_number, role, is_active, account_status, owner_verification_status, created_at FROM users WHERE id = $1',
      [req.user.sub],
    );
    const user = result.rows[0];
    if (!user || !user.is_active || user.account_status === 'pending_invitation')
      return res.status(401).json({ message: 'Account is unavailable.' });
    return res.json({ user, permissions: ROLE_PERMISSIONS[user.role] });
  } catch (error) {
    console.error('Current user error:', error.message);
    return res.status(500).json({ message: 'Unable to fetch account.' });
  }
});

// GET /api/auth/permissions
router.get('/permissions', authenticateToken, (req, res) => {
  res.json({ role: req.user.role, permissions: ROLE_PERMISSIONS[req.user.role] || [] });
});

module.exports = router;

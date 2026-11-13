const express = require('express');
const multer = require('multer');
const db = require('../../config/database');
const { maxBytes } = require('../images/image-processing');
const { readProfileSetupToken, saveProfilePhoto } = require('../images/profile-photo');
const { rateLimit } = require('../invitations/invitation-mail');
const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1, fields: 0 },
});
router.post(
  '/registration-photo',
  rateLimit(12, 15 * 60 * 1000),
  async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const claims = readProfileSetupToken(req.get('X-Profile-Setup-Token') || '');
      const user = (
        await db.query(
          'SELECT id,is_active,account_status,session_version FROM users WHERE id=$1',
          [claims.sub],
        )
      ).rows[0];
      if (
        !user ||
        !user.is_active ||
        user.account_status !== 'active' ||
        Number(user.session_version || 0) !== claims.ver
      )
        return res
          .status(401)
          .json({
            message: 'Photo setup has expired. Sign in to upload your profile photo later.',
          });
      req.profileSetupUserId = user.id;
      next();
    } catch {
      res
        .status(401)
        .json({
          message: 'Photo setup has expired. You can skip and upload a photo after signing in.',
        });
    }
  },
  (req, res, next) =>
    upload.single('image')(req, res, (error) => {
      if (error)
        return res
          .status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
          .json({ message: 'Upload one JPG, PNG, or WebP image up to 5 MB.' });
      next();
    }),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ message: 'Choose a profile photo first.' });
    const image = await saveProfilePhoto(db, req.profileSetupUserId, req.file);
    res.status(201).json(image);
  },
);
module.exports = router;

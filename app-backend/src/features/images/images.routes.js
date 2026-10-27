const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { uploadsDirectory } = require('../../config/paths');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, getRoomWithOwner, isHouseOwner, isAdmin } = require('../../shared/http-helpers');

const router = express.Router();
const allowed = new Set(['profile', 'property', 'room', 'permit', 'other']);
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const type = allowed.has(req.body.imageType) ? req.body.imageType : 'other';
    const folder = path.join(uploadsDirectory, type);
    fs.mkdirSync(folder, { recursive: true });
    cb(null, folder);
  },
  filename: (req, file, cb) =>
    cb(
      null,
      `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`,
    ),
});
const upload = multer({
  storage,
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith('image/')),
});

router.get('/', authenticateToken, async (req, res) => {
  const result = await db.query('SELECT * FROM images WHERE owner_id=$1 ORDER BY created_at DESC', [
    req.user.sub,
  ]);
  res.json(result.rows);
});
router.post(
  '/',
  authenticateToken,
  authorize('profile:update_own'),
  upload.single('image'),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ message: 'A valid image file is required.' });
    const type = allowed.has(req.body.imageType) ? req.body.imageType : 'other';
    const propertyId = req.body.propertyId ? Number(req.body.propertyId) : null;
    const roomId = req.body.roomId ? Number(req.body.roomId) : null;
    if ((type === 'property' && !propertyId) || (type === 'room' && !roomId))
      return res.status(400).json({ message: `${type}Id is required for a ${type} image.` });
    if (propertyId && !(await isHouseOwner(req.user, propertyId)))
      return res.status(403).json({ message: 'You can only upload images for your own property.' });
    if (roomId) {
      const room = await getRoomWithOwner(roomId);
      if (!room || (!isAdmin(req.user) && Number(room.owner_id) !== Number(req.user.sub)))
        return res.status(403).json({ message: 'You can only upload images for your own room.' });
    }
    const uploadRoot = uploadsDirectory;
    const relativeFilePath = path.relative(uploadRoot, req.file.path).split(path.sep).join('/');
    const fileUrl = `/uploads/${relativeFilePath}`;
    const result = await db.query(
      'INSERT INTO images(owner_id,property_id,room_id,image_type,file_url,original_name,mime_type) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [req.user.sub, propertyId, roomId, type, fileUrl, req.file.originalname, req.file.mimetype],
    );
    if (type === 'profile') {
      await db.query('UPDATE users SET profile_image=$1 WHERE id=$2', [fileUrl, req.user.sub]);
    } else if (type === 'permit' && req.body.documentKind === 'government_id') {
      await db.query('UPDATE users SET government_id_image=$1 WHERE id=$2', [
        fileUrl,
        req.user.sub,
      ]);
    } else if (type === 'permit') {
      await db.query(
        `UPDATE users SET business_documents = business_documents || jsonb_build_array($1::text), permit_image=COALESCE(permit_image,$1) WHERE id=$2`,
        [fileUrl, req.user.sub],
      );
    }
    res.status(201).json(result.rows[0]);
  },
);

router.delete('/room/:roomId', authenticateToken, authorize('profile:update_own'), async (req, res) => {
  const roomId = Number(req.params.roomId);
  const fileUrl = String(req.body?.fileUrl || '');
  if (!roomId || !fileUrl) return res.status(400).json({ message: 'Room and image are required.' });

  const room = await getRoomWithOwner(roomId);
  if (!room || (!isAdmin(req.user) && Number(room.owner_id) !== Number(req.user.sub))) {
    return res.status(403).json({ message: 'You can only remove images from your own room.' });
  }

  const result = await db.query(
    `DELETE FROM images
     WHERE room_id=$1 AND image_type='room' AND file_url=$2
     RETURNING file_url`,
    [roomId, fileUrl],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'Room image was not found.' });

  const uploadRoot = uploadsDirectory;
  const storedFile = path.resolve(uploadRoot, result.rows[0].file_url.replace(/^\/uploads\//, ''));
  if (storedFile.startsWith(uploadRoot + path.sep)) fs.unlink(storedFile, () => {});
  res.status(204).end();
});

module.exports = router;

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { uploadsDirectory } = require('../../config/paths');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, getRoomWithOwner, isHouseOwner, isAdmin } = require('../../shared/http-helpers');
const { roomEditAccess, withRoomEdit } = require('../rooms/room-edit-access');
const { event, fail } = require('../property-team/access');
const { roomPhotoRequiredMessage } = require('../rooms/room-visibility');

const router = express.Router();
const allowed = new Set(['profile', 'property', 'room', 'permit', 'other']);
const { normalizeImage, maxBytes } = require('./image-processing');
const { randomUUID } = require('node:crypto');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1, fields: 5, fieldSize: 1024 },
  fileFilter: (req, file, cb) =>
    cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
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
  (req, res, next) =>
    upload.single('image')(req, res, (error) =>
      error
        ? res
            .status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
            .json({ message: 'Upload one JPG, PNG, or WebP image up to 5 MB.' })
        : next(),
    ),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ message: 'A valid image file is required.' });
    const type = allowed.has(req.body.imageType) ? req.body.imageType : 'other';
    const propertyId = req.body.propertyId ? Number(req.body.propertyId) : null;
    const roomId = req.body.roomId ? Number(req.body.roomId) : null;
    if ([propertyId, roomId].some((id) => id !== null && (!Number.isSafeInteger(id) || id <= 0)))
      return res.status(400).json({ message: 'Choose a valid property or room.' });
    if ((type === 'property' && !propertyId) || (type === 'room' && !roomId))
      return res.status(400).json({ message: `${type}Id is required for a ${type} image.` });
    if (propertyId && !(await isHouseOwner(req.user, propertyId)))
      return res.status(403).json({ message: 'You can only upload images for your own property.' });
    if (roomId && type !== 'room') {
      const room = await getRoomWithOwner(roomId);
      if (!room || (!isAdmin(req.user) && Number(room.owner_id) !== Number(req.user.sub)))
        return res.status(403).json({ message: 'You can only upload images for your own room.' });
    }
    if (type === 'profile') {
      if (propertyId || roomId) return res.status(400).json({ message: 'Profile photos cannot be linked to a room or property.' });
      const image = await require('./profile-photo').saveProfilePhoto(db, req.user.sub, req.file);
      return res.status(201).json(image);
    }
    // Validate ownership and decode before writing any file to persistent storage.
    let buffer;
    try {
      buffer = await normalizeImage(req.file.buffer);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
    const folder = path.join(uploadsDirectory, type);
    const stored = path.join(folder, randomUUID() + '.webp');
    const relativeFilePath = path.relative(uploadsDirectory, stored).split(path.sep).join('/');
    const fileUrl = `/uploads/${relativeFilePath}`;
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      let photoOwnerId = req.user.sub;
      if (type === 'room') {
        const { room, delegated } = await roomEditAccess(client, roomId, req.user, req.query.delegated === '1');
        if (delegated) {
          const { rows: [photos] } = await client.query(
            "SELECT count(*)::integer AS total FROM images WHERE room_id=$1 AND image_type='room'", [roomId]);
          if (photos.total >= 5) throw fail(400, 'Choose up to 5 photos for this room.');
          photoOwnerId = room.owner_id;
          await event(client, room.boarding_house_id, req.user.sub, 'room_photo_added', null,
            'Room ' + room.room_number, { roomId, roomNumber: room.room_number });
        }
      }
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.writeFile(stored, buffer, { flag: 'wx' });
      const result = await client.query(
        'INSERT INTO images(owner_id,property_id,room_id,image_type,file_url,original_name,mime_type) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [
          photoOwnerId,
          propertyId,
          roomId,
          type,
          fileUrl,
          String(req.file.originalname).slice(0, 200),
          'image/webp',
        ],
      );
      if (type === 'permit' && req.body.documentKind === 'government_id') {
        await client.query('UPDATE users SET government_id_image=$1 WHERE id=$2', [
          fileUrl,
          req.user.sub,
        ]);
      } else if (type === 'permit') {
        await client.query(
          `UPDATE users SET business_documents = business_documents || jsonb_build_array($1::text), permit_image=COALESCE(permit_image,$1) WHERE id=$2`,
          [fileUrl, req.user.sub],
        );
      }
      await client.query('COMMIT');
      res.status(201).json(result.rows[0]);
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      await fs.promises.unlink(stored).catch(() => {});
      throw error;
    } finally {
      client?.release();
    }
  },
);

router.delete(
  '/room/:roomId',
  authenticateToken,
  authorize('profile:update_own'),
  async (req, res) => {
    const roomId = Number(req.params.roomId);
    const fileUrl = String(req.body?.fileUrl || '');
    if (!roomId || !fileUrl)
      return res.status(400).json({ message: 'Room and image are required.' });

    const result = await withRoomEdit(db, roomId, req.user, req.query.delegated === '1', async (client, { room, delegated }) => {
      const removed = await client.query(
        `DELETE FROM images
     WHERE room_id=$1 AND image_type='room' AND file_url=$2
     RETURNING file_url`,
        [roomId, fileUrl],
      );
      if (removed.rowCount && delegated && room.is_public !== false) {
        const remaining = await client.query(
          "SELECT 1 FROM images WHERE room_id=$1 AND image_type='room' AND file_url<>'' LIMIT 1", [roomId]);
        if (!remaining.rowCount) throw fail(400, roomPhotoRequiredMessage);
      }
      if (removed.rowCount && delegated) await event(client, room.boarding_house_id, req.user.sub,
        'room_photo_removed', null, 'Room ' + room.room_number, { roomId, roomNumber: room.room_number });
      return removed;
    });
    if (!result.rowCount) return res.status(404).json({ message: 'Room image was not found.' });

    const uploadRoot = uploadsDirectory;
    const storedFile = path.resolve(
      uploadRoot,
      result.rows[0].file_url.replace(/^\/uploads\//, ''),
    );
    if (storedFile.startsWith(uploadRoot + path.sep)) fs.unlink(storedFile, () => {});
    res.status(204).end();
  },
);

module.exports = router;

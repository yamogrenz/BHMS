const express = require('express');
const multer = require('multer');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { rateLimit } = require('../invitations/invitation-mail');
const {
  directory,
  maxVideoBytes,
  uuid,
  fail,
  metadata,
  inspectVideo,
  cleanPending,
} = require('./message-videos');
const router = express.Router();
router.use(authenticateToken, async (req, res, next) => {
  try {
    const user = (
      await db.query('SELECT role FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE', [
        req.user.sub,
        req.user.role,
      ])
    ).rows[0];
    if (!user || !['tenant', 'owner', 'admin'].includes(user.role))
      throw fail('An active account is required.', 403);
    res.set('Cache-Control', 'no-store');
    next();
  } catch (error) {
    next(error);
  }
});
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, done) =>
      fs.mkdir(directory, { recursive: true }).then(() => done(null, directory), done),
    filename: (req, file, done) => done(null, randomUUID() + '.upload'),
  }),
  limits: { fileSize: maxVideoBytes, files: 1, fields: 0, parts: 1 },
  fileFilter: (req, file, done) =>
    done(
      ['video/mp4', 'video/webm'].includes(file.mimetype)
        ? null
        : fail('Choose an MP4 or WebM video.'),
      ['video/mp4', 'video/webm'].includes(file.mimetype),
    ),
});
router.post('/:scope', rateLimit(20, 3600000), async (req, res, next) => {
  if (
    !['chat', 'support'].includes(req.params.scope) ||
    (req.params.scope === 'chat' && req.user.role === 'admin')
  )
    return next(fail('Choose a valid message destination.'));
  try {
    await cleanPending(db);
    const count = (
      await db.query(
        'SELECT count(*)::int AS count FROM message_video_uploads WHERE owner_id=$1 AND chat_message_id IS NULL AND support_message_id IS NULL',
        [req.user.sub],
      )
    ).rows[0].count;
    if (count >= 10)
      return next(
        fail(
          'You have too many unsent videos. Remove an attachment before uploading another.',
          429,
        ),
      );
    upload.single('video')(req, res, async (error) => {
      try {
        if (error)
          throw fail(
            error.code === 'LIMIT_FILE_SIZE'
              ? 'Each video must be 20 MB or smaller.'
              : 'Upload one MP4 or WebM video, up to 20 MB.',
            error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
          );
        if (!req.file) throw fail('Choose a video to upload.');
        const verified = await inspectVideo(req.file.path, req.file.mimetype);
        const row = (
          await db.query(
            `INSERT INTO message_video_uploads(owner_id,scope,storage_key,original_name,mime_type,size_bytes,duration_seconds)
          VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
            [
              req.user.sub,
              req.params.scope,
              req.file.filename,
              String(req.file.originalname)
                .replace(/[\x00-\x1f]/g, '')
                .slice(0, 160),
              verified.mimeType,
              req.file.size,
              verified.duration,
            ],
          )
        ).rows[0];
        res.status(201).json(metadata(row));
      } catch (error) {
        if (req.file) await fs.unlink(req.file.path).catch(() => {});
        next(error);
      }
    });
  } catch (error) {
    next(error);
  }
});
router.get('/:id', async (req, res, next) => {
  try {
    if (!uuid(req.params.id)) throw fail('Video not found.', 404);
    const row = (
      await db.query(
        `SELECT v.* FROM message_video_uploads v
      LEFT JOIN chat_messages m ON m.id=v.chat_message_id LEFT JOIN chat_conversations c ON c.id=m.conversation_id
      LEFT JOIN chat_inbox_state s ON s.conversation_id=c.id AND s.user_id=$2
      LEFT JOIN support_messages sm ON sm.id=v.support_message_id LEFT JOIN support_tickets t ON t.id=sm.ticket_id
      WHERE v.id=$1 AND (
        (v.chat_message_id IS NULL AND v.support_message_id IS NULL AND v.owner_id=$2) OR
        (m.unsent_at IS NULL AND (c.tenant_id=$2 OR c.owner_id=$2) AND m.id>COALESCE(s.deleted_through_id,0)) OR
        (sm.id IS NOT NULL AND sm.unsent_at IS NULL AND ($3='admin' OR (t.requester_id=$2 AND NOT sm.internal)))
      )`,
        [req.params.id, req.user.sub, req.user.role],
      )
    ).rows[0];
    if (!row) throw fail('Video not found.', 404);
    res.type(row.mime_type);
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(directory, path.basename(row.storage_key)), (error) => {
      if (error && !res.headersSent) next(fail('Video unavailable.', 404));
    });
  } catch (error) {
    next(error);
  }
});
router.delete('/:id', async (req, res, next) => {
  try {
    if (!uuid(req.params.id)) throw fail('Video not found.', 404);
    const row = (
      await db.query(
        'DELETE FROM message_video_uploads WHERE id=$1 AND owner_id=$2 AND chat_message_id IS NULL AND support_message_id IS NULL RETURNING storage_key',
        [req.params.id, req.user.sub],
      )
    ).rows[0];
    if (row) await fs.unlink(path.join(directory, path.basename(row.storage_key))).catch(() => {});
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
module.exports = router;

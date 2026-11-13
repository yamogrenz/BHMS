const path = require('node:path');
const fs = require('node:fs/promises');
const { uploadsDirectory } = require('../../config/paths');
const { authenticateToken } = require('../../shared/auth');
const publicImage = (row) =>
  ['room', 'profile'].includes(row.image_type) ||
  (row.image_type === 'property' && !/permit|government|document/i.test(row.original_name || ''));
function uploadAccess(db) {
  return async (req, res, next) => {
    try {
      const requested = '/uploads' + req.path;
      const record = (
        await db.query(
          'SELECT id,owner_id,image_type,original_name,file_url FROM images WHERE file_url=$1 ORDER BY id DESC LIMIT 1',
          [requested],
        )
      ).rows[0];
      if (!record) return res.status(404).json({ message: 'Photo not found.' });
      if (!publicImage(record)) {
        let authorized = false;
        authenticateToken(req, res, () => {
          authorized = true;
        });
        if (!authorized) return;
        if (req.user.role !== 'admin' && Number(record.owner_id) !== Number(req.user.sub))
          return res.status(403).json({ message: 'You cannot view this document.' });
        res.set('Cache-Control', 'no-store');
      } else res.set('Cache-Control', 'public, max-age=60');
      let filename = path.resolve(uploadsDirectory, record.file_url.slice('/uploads/'.length));
      if (!filename.startsWith(uploadsDirectory + path.sep)) return res.sendStatus(404);
      try {
        await fs.access(filename);
      } catch {
        if (!record.file_url.startsWith('/uploads/room/')) return res.sendStatus(404);
        filename = path.join(uploadsDirectory, 'other', path.basename(filename));
      }
      const realRoot = await fs.realpath(uploadsDirectory),
        realFile = await fs.realpath(filename);
      if (!realFile.startsWith(realRoot + path.sep) || !/\.(webp|jpe?g|png|gif)$/i.test(realFile))
        return res.sendStatus(404);
      filename = realFile;
      res.set('X-Content-Type-Options', 'nosniff');
      res.sendFile(filename, { dotfiles: 'deny' }, (error) => {
        if (error && !res.headersSent) res.status(404).json({ message: 'Photo not found.' });
      });
    } catch (error) {
      next(error);
    }
  };
}
module.exports = { uploadAccess, publicImage };

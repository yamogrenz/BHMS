const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHmac } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { uploadsDirectory } = require('../../config/paths');
const { normalizeImage } = require('./image-processing');

// A different signing key keeps this limited onboarding grant out of access-token APIs.
const setupKey = () =>
  createHmac('sha256', process.env.JWT_SECRET).update('profile-photo-setup-v1').digest();
function issueProfileSetupToken(user) {
  return jwt.sign(
    { sub: user.id, purpose: 'profile-photo', ver: Number(user.session_version || 0) },
    setupKey(),
    { expiresIn: '15m' },
  );
}
function readProfileSetupToken(token) {
  const claims = jwt.verify(token, setupKey(), { algorithms: ['HS256'] });
  if (
    claims.purpose !== 'profile-photo' ||
    !Number.isSafeInteger(Number(claims.sub)) ||
    Number(claims.sub) <= 0
  )
    throw new Error('Invalid setup token');
  return claims;
}
async function saveProfilePhoto(db, userId, file) {
  const buffer = await normalizeImage(file.buffer);
  const folder = path.join(uploadsDirectory, 'profile');
  await fs.mkdir(folder, { recursive: true });
  const stored = path.join(folder, randomUUID() + '.webp');
  const fileUrl = '/uploads/profile/' + path.basename(stored);
  await fs.writeFile(stored, buffer, { flag: 'wx' });
  let client,
    previous = [],
    image;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const user = (await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]))
      .rows[0];
    if (!user) throw Object.assign(new Error('Account not found.'), { status: 404 });
    image = (
      await client.query(
        "INSERT INTO images(owner_id,image_type,file_url,original_name,mime_type) VALUES($1,'profile',$2,$3,'image/webp') RETURNING *",
        [userId, fileUrl, String(file.originalname || 'profile-photo').slice(0, 200)],
      )
    ).rows[0];
    await client.query('UPDATE users SET profile_image=$1 WHERE id=$2', [fileUrl, userId]);
    previous = (
      await client.query(
        "DELETE FROM images WHERE owner_id=$1 AND image_type='profile' AND id<>$2 RETURNING file_url",
        [userId, image.id],
      )
    ).rows;
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    await fs.unlink(stored).catch(() => {});
    throw error;
  } finally {
    client?.release();
  }
  for (const row of previous) {
    if (/^\/uploads\/profile\/[\w-]+\.(webp|png|jpe?g)$/i.test(row.file_url))
      await fs.unlink(path.join(folder, path.basename(row.file_url))).catch(() => {});
  }
  return image;
}
module.exports = { issueProfileSetupToken, readProfileSetupToken, saveProfilePhoto };

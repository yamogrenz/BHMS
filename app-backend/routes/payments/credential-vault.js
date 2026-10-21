const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const keyPath = path.resolve(__dirname, '../../.private/payment-credentials.key');

function encryptionKey(create = false) {
  const configured = process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY;
  if (configured) {
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32 || key.toString('base64') !== configured) throw new Error('Invalid credential encryption key configuration.');
    return key;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Production credential encryption key is not configured.');
  if (fs.existsSync(keyPath)) {
    const key = fs.readFileSync(keyPath);
    if (key.length !== 32) throw new Error('Invalid local credential encryption key.');
    return key;
  }
  if (!create) throw new Error('Credential encryption storage is not configured.');
  // Local development only: generated on the first successful owner connection,
  // outside uploads/static directories. Production uses a dedicated environment secret.
  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  try { fs.writeFileSync(keyPath, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return encryptionKey();
}
function storageAvailable() {
  try { encryptionKey(); return true; }
  catch { return !process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY && process.env.NODE_ENV !== 'production' && !fs.existsSync(keyPath); }
}
function seal(ownerId, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(true), iv);
  cipher.setAAD(Buffer.from(`owner-payment:${Number(ownerId)}`));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${data.toString('base64')}`;
}
function unseal(ownerId, value) {
  const [version, iv, tag, data, extra] = String(value).split('.');
  if (version !== 'v1' || !iv || !tag || !data || extra !== undefined) throw new Error('Invalid encrypted credentials.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAAD(Buffer.from(`owner-payment:${Number(ownerId)}`));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
}
module.exports = { seal, unseal, storageAvailable };

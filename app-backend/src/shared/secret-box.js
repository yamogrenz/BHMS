const { randomBytes, createCipheriv, createDecipheriv, createHash } = require('node:crypto');
function key(name = 'AUTH_DATA_KEY') {
  const value = process.env[name] || '';
  if (!/^[a-f0-9]{64}$/i.test(value))
    throw new Error(`${name} must be 32 random bytes encoded as hex.`);
  return Buffer.from(value, 'hex');
}
function seal(value, context, name) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(name), iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}
function open(value, context, name) {
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 28) throw new Error('Invalid encrypted data.');
  const cipher = createDecipheriv('aes-256-gcm', key(name), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
}
const digest = (value) => createHash('sha256').update(value).digest('hex');
module.exports = { key, seal, open, digest };

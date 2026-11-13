// RFC 4226/6238; HMAC and encryption use Node's native cryptography.
const { randomBytes, createHmac, timingSafeEqual } = require('node:crypto');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function encode(bytes) {
  let bits = 0,
    value = 0,
    result = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
function decode(secret) {
  let bits = 0,
    value = 0;
  const bytes = [];
  for (const char of secret) {
    const n = alphabet.indexOf(char);
    if (n < 0) throw new Error('Invalid authenticator secret');
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
function code(secret, counter, digits = 6) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', decode(secret)).update(message).digest(),
    offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
function verify(secret, supplied, last = -1, now = Date.now()) {
  if (typeof supplied !== 'string' || !/^\d{6}$/.test(supplied)) return null;
  const step = Math.floor(now / 30000);
  for (const counter of [step, step - 1, step + 1])
    if (
      counter >= 0 &&
      counter > Number(last) &&
      timingSafeEqual(Buffer.from(code(secret, counter)), Buffer.from(supplied))
    )
      return counter;
  return null;
}
module.exports = { encode, decode, code, verify, newSecret: () => encode(randomBytes(20)) };

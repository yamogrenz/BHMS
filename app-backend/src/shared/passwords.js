const { createHash } = require('node:crypto');
const argon2 = require('argon2');
const bcrypt = require('bcrypt');

const MIN_LENGTH = 15;
const MAX_LENGTH = 128;
const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const error = (status, message) => Object.assign(new Error(message), { status });
const common = new Set([
  '123456789012345',
  '1234567890123456',
  '12345678901234567890',
  'passwordpassword',
  'password123456789',
  'password12345678',
  'qwertyuiopasdfgh',
  'qwertyuiopasdfghjkl',
  'letmeinletmeinletmein',
  'kalirentkalirent',
  'kalirentpassword',
  'correct horse battery staple',
]);

function normalize(password) {
  return password.normalize('NFC');
}
function passwordProblem(password, context = {}) {
  if (
    typeof password !== 'string' ||
    password.length > MAX_LENGTH * 8 ||
    /[\uD800-\uDFFF]/u.test(password)
  )
    return 'Enter a valid password using 15–128 characters.';
  const value = normalize(password),
    length = [...value].length;
  if (length < MIN_LENGTH || length > MAX_LENGTH)
    return 'Use 15–128 characters. A phrase of several unrelated words works well.';
  const folded = value.toLocaleLowerCase('en-US');
  if (
    common.has(folded) ||
    /^(.)\1+$/su.test(value) ||
    !value.trim() ||
    [context.email, context.fullName].some(
      (v) => typeof v === 'string' && v.trim().toLocaleLowerCase('en-US') === folded,
    )
  )
    return 'Choose a less predictable password. Avoid common passwords, your name, or your email address.';
  return '';
}

// Cache only public hash ranges, never passwords or complete password hashes.
const ranges = new Map();
async function breached(password, request = global.fetch) {
  const hash = createHash('sha1').update(normalize(password), 'utf8').digest('hex').toUpperCase();
  const prefix = hash.slice(0, 5),
    cached = ranges.get(prefix);
  let suffixes = cached?.until > Date.now() ? cached.suffixes : null;
  if (!suffixes) {
    try {
      const response = await request('https://api.pwnedpasswords.com/range/' + prefix, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'KALIrent-Password-Check' },
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error();
      const text = await response.text();
      if (text.length > 1_000_000) throw new Error();
      suffixes = new Set();
      let valid = 0;
      for (const line of text.split(/\r?\n/)) {
        if (!line) continue;
        const match = /^([A-F0-9]{35}):(\d+)$/i.exec(line);
        if (!match) throw new Error();
        valid++;
        if (Number(match[2]) > 0) suffixes.add(match[1].toUpperCase());
      }
      if (!valid) throw new Error();
      if (ranges.size >= 100) ranges.delete(ranges.keys().next().value);
      ranges.set(prefix, { suffixes, until: Date.now() + 60 * 60 * 1000 });
    } catch {
      throw error(
        503,
        'Password safety checking is temporarily unavailable. Your password was not saved. Please try again shortly.',
      );
    }
  }
  return suffixes.has(hash.slice(5));
}

async function assertPassword(password, context) {
  const problem = passwordProblem(password, context);
  if (problem) throw error(400, problem);
  if (await breached(password))
    throw error(
      400,
      'This password appears in known data breaches. Choose a different, unique password.',
    );
}
async function hashPassword(password) {
  return argon2.hash(normalize(password), options);
}
async function createPasswordHash(password, context) {
  await assertPassword(password, context);
  return hashPassword(password);
}
async function verifyPassword(password, hash) {
  if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 4096)
    return { matches: false, needsRehash: false };
  // Missing accounts still pay the same Argon2 verification cost.
  if (typeof hash !== 'string') {
    dummyHash ||= hashPassword(
      'dummy-only-' + require('node:crypto').randomBytes(24).toString('hex'),
    );
    await argon2.verify(await dummyHash, typeof password === 'string' ? normalize(password) : '');
    return { matches: false, needsRehash: false };
  }
  if (
    typeof password !== 'string' ||
    !password ||
    Buffer.byteLength(password) > 4096 ||
    typeof hash !== 'string'
  )
    return { matches: false, needsRehash: false };
  try {
    if (hash.startsWith('$argon2id$')) {
      const matches = await argon2.verify(hash, normalize(password));
      return { matches, needsRehash: matches && argon2.needsRehash(hash, options) };
    }
    // Old bcrypt credentials are verified exactly as entered, without normalization or truncation.
    const matches =
      /^\$2[ab]\$/.test(hash) &&
      Buffer.byteLength(password) <= 72 &&
      (await bcrypt.compare(password, hash));
    return { matches: !!matches, needsRehash: !!matches };
  } catch {
    return { matches: false, needsRehash: false };
  }
}

let dummyHash;
module.exports = {
  MIN_LENGTH,
  MAX_LENGTH,
  passwordProblem,
  assertPassword,
  createPasswordHash,
  hashPassword,
  verifyPassword,
  breached,
};

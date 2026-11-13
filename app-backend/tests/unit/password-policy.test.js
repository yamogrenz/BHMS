const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const bcrypt = require('bcrypt');
const p = require('../../src/shared/passwords');
test('same 15–128 code-point limits allow spaces and Unicode after NFC normalization', () => {
  for (const value of [
    'sky river cedar amber',
    '🦋'.repeat(15),
    'é'.repeat(128),
    'e\u0301'.repeat(15),
  ])
    assert.equal(p.passwordProblem(value).includes('15–128'), false);
  for (const value of [
    'a'.repeat(14),
    '🦋'.repeat(14),
    'é'.repeat(129),
    'x'.repeat(129),
    null,
    {},
    'abc\ud800defghijklmnop',
  ])
    assert(p.passwordProblem(value));
  assert.equal(p.passwordProblem('blue river cedar amber'), '');
  assert.equal(p.passwordProblem('a\u0302\u0301'.repeat(127) + 'x'), '');
  assert(p.passwordProblem('passwordpassword'));
  assert(p.passwordProblem('a'.repeat(15)));
  assert(p.passwordProblem('long-email@example.test', { email: 'long-email@example.test' }));
});
test('Argon2id stores full Unicode passphrases beyond 72 bytes and uses separate salts', async () => {
  const value = '🌻🦋🌳'.repeat(12) + ' cedar sky';
  const a = await p.hashPassword(value),
    b = await p.hashPassword(value);
  assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(a, b);
  assert.deepEqual(await p.verifyPassword(value, a), { matches: true, needsRehash: false });
  assert.equal((await p.verifyPassword(value + '!', a)).matches, false);
  const normalized = await p.hashPassword('e\u0301'.repeat(15) + ' cedar');
  assert.equal((await p.verifyPassword('é'.repeat(15) + ' cedar', normalized)).matches, true);
});
test('login accepts decomposed Unicode passphrases whose normalized value meets the policy',async()=>{
  const raw='\u1100\u1161\u11A8'.repeat(127)+'x';
  assert(Buffer.byteLength(raw)>1024);assert.equal(p.passwordProblem(raw),'');
  const hash=await p.hashPassword(raw);assert.equal((await p.verifyPassword(raw,hash)).matches,true);
});
test('legacy bcrypt permits old short passwords but never truncates or normalizes input', async () => {
  const hash = await bcrypt.hash('old-pass', 4);
  assert.deepEqual(await p.verifyPassword('old-pass', hash), { matches: true, needsRehash: true });
  assert.equal((await p.verifyPassword('wrong', hash)).matches, false);
  const long = await bcrypt.hash('x'.repeat(72), 4);
  assert.equal((await p.verifyPassword('x'.repeat(73), long)).matches, false);
  assert.equal((await p.verifyPassword('any', 'malformed hash')).matches, false);
});
test('breach lookup sends only five hash characters with padding and ignores zero-count entries', async () => {
  const value = 'cedar-glacier-planet-9357',
    hash = createHash('sha1').update(value).digest('hex').toUpperCase();
  let requests = 0;
  const result = await p.breached(value, async (url, options) => {
    requests++;
    assert.equal(url, 'https://api.pwnedpasswords.com/range/' + hash.slice(0, 5));
    assert.equal(options.headers['Add-Padding'], 'true');
    assert.equal(options.body, undefined);
    return { ok: true, text: async () => hash.slice(5) + ':8\r\n' + 'A'.repeat(35) + ':0' };
  });
  assert.equal(result, true);
  assert.equal(
    await p.breached(value, () => {
      throw Error('Should use cached public range');
    }),
    true,
  );
  assert.equal(requests, 1);
  const other = 'river-cloud-sunbeam-421',
    suffix = createHash('sha1').update(other).digest('hex').toUpperCase().slice(5);
  assert.equal(
    await p.breached(other, async () => ({ ok: true, text: async () => suffix + ':0' })),
    false,
  );
});
test('unavailable or malformed range responses fail closed without leaking the password', async () => {
  for (const [i, request] of [
    async () => {
      throw Error('private-network-detail');
    },
    async () => ({ ok: false }),
    async () => ({ ok: true, text: async () => '' }),
    async () => ({ ok: true, text: async () => '<html>proxy error</html>' }),
  ].entries()) {
    await assert.rejects(
      p.breached('amber-snow-quiet-7631-' + i, request),
      (e) =>
        e.status === 503 &&
        !e.message.includes('private-network-detail') &&
        e.message.includes('not saved'),
    );
  }
});

// Install before a test captures global.fetch. Only the public password range API is mocked.
const { after } = require('node:test');
const original = global.fetch;
global.fetch = (url, options) =>
  String(url).startsWith('https://api.pwnedpasswords.com/range/')
    ? Promise.resolve({ ok: true, text: async () => '0'.repeat(35) + ':0\r\n' })
    : original(url, options);
after(() => {
  global.fetch = original;
});

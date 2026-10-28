const assert = require('node:assert/strict');
const { test } = require('node:test');
const provider = require('../../src/features/payments/paymongo');
test('platform operations send parent credentials; linked payments always include Account-ID', async () => {
  const original = global.fetch,
    calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ data: { id: 'test' } }) };
  };
  try {
    const parent = {
      secretKey: 'sk_test_parent123',
      parentAccountId: 'org_parent123',
      fingerprint: 'parent',
    };
    await provider.api(parent, '/v2/linking_requests/invites', { invites: [] });
    await provider.api(
      provider.childConfig(parent, 'org_child123', 7),
      '/v2/checkout_sessions',
      { data: {} },
      'once-only',
    );
    await provider.api(
      provider.childConfig(parent, 'org_child123', 7),
      '/v1/checkout_sessions/cs_test123',
    );
    assert.equal(calls[0].url, 'https://accounts-api.paymongo.com/v2/linking_requests/invites');
    assert.equal(calls[0].options.headers['Account-ID'], undefined);
    for (const call of calls.slice(1)) {
      assert.equal(call.options.headers['Account-ID'], 'org_child123');
      assert.equal(
        call.options.headers.Authorization,
        `Basic ${Buffer.from('sk_test_parent123:').toString('base64')}`,
      );
    }
    assert.equal(calls[1].options.headers['Idempotency-Key'], 'once-only');
    assert.equal(calls[2].options.method, 'GET');
    assert.equal(provider.childConfig(parent, 'org_parent123', 7), null);
    await assert.rejects(
      provider.api(
        { secretKey: parent.secretKey, linkedAccountId: 'bad' },
        '/v2/checkout_sessions',
        {},
      ),
    );
    assert.equal(calls.length, 3);
  } finally {
    global.fetch = original;
  }
});
test('live platform checkout requires explicit enablement, valid organization and HTTPS origins', () => {
  const env = {
    PAYMONGO_PLATFORM_SECRET_KEY: 'sk_live_parent123',
    PAYMONGO_PLATFORM_ACCOUNT_ID: 'org_parent123',
    PUBLIC_APP_URL: 'https://app.example',
    PUBLIC_API_URL: 'https://api.example',
  };
  assert.equal(provider.platformConfig(env), null);
  assert.equal(provider.platformConfig({ ...env, PAYMONGO_LIVE_ENABLED: 'true' }).live, true);
  for (const change of [
    { PUBLIC_APP_URL: 'http://localhost:4200' },
    { PUBLIC_API_URL: 'https://api.example/path' },
    { PAYMONGO_PLATFORM_ACCOUNT_ID: 'bad' },
  ])
    assert.equal(
      provider.platformConfig({ ...env, PAYMONGO_LIVE_ENABLED: 'true', ...change }),
      null,
    );
});

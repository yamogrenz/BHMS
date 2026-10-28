const crypto = require('crypto');
const { positiveId } = require('./payment-fields');

const accountId = (value) => /^org_[A-Za-z0-9]{6,100}$/.test(value || '');
function platformConfig(env = process.env) {
  const secretKey = env.PAYMONGO_PLATFORM_SECRET_KEY;
  const parentAccountId = env.PAYMONGO_PLATFORM_ACCOUNT_ID;
  if (!/^sk_(test|live)_[A-Za-z0-9]{8,200}$/.test(secretKey || '') || !accountId(parentAccountId))
    return null;
  const live = secretKey.startsWith('sk_live_');
  if (live && env.PAYMONGO_LIVE_ENABLED !== 'true') return null;
  try {
    const app = new URL(env.PUBLIC_APP_URL),
      api = new URL(env.PUBLIC_API_URL);
    for (const url of [app, api]) {
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !['', '/'].includes(url.pathname) ||
        !(
          url.protocol === 'https:' ||
          (!live && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
        )
      )
        return null;
    }
    return {
      secretKey,
      parentAccountId,
      live,
      appUrl: app.origin,
      apiUrl: api.origin,
      webhookSecret: env.PAYMONGO_PLATFORM_WEBHOOK_SECRET,
      fingerprint: crypto
        .createHash('sha256')
        .update(`${parentAccountId}:${secretKey}`)
        .digest('hex'),
    };
  } catch {
    return null;
  }
}
function childConfig(platform, linkedAccountId, ownerId) {
  if (
    !platform ||
    !accountId(linkedAccountId) ||
    linkedAccountId === platform.parentAccountId ||
    !positiveId(ownerId)
  )
    return null;
  return {
    ...platform,
    linkedAccountId,
    ownerId: Number(ownerId),
    fingerprint: crypto
      .createHash('sha256')
      .update(`${platform.fingerprint}:${linkedAccountId}`)
      .digest('hex'),
  };
}

function ownerConfig(ownerId, env = process.env) {
  if (!positiveId(ownerId)) return null;
  const prefix = `PAYMONGO_OWNER_${Number(ownerId)}`;
  const secretKey = env[`${prefix}_SECRET_KEY`];
  const webhookSecret = env[`${prefix}_WEBHOOK_SECRET`];
  if (!/^sk_(test|live)_[A-Za-z0-9]+$/.test(secretKey || '') || !webhookSecret) return null;
  const live = secretKey.startsWith('sk_live_');
  if (live && env.PAYMONGO_LIVE_ENABLED !== 'true') return null;
  try {
    const appUrl = new URL(env.PUBLIC_APP_URL);
    const apiUrl = new URL(env.PUBLIC_API_URL);
    const safe = (url) =>
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (!live && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
    if (!safe(appUrl) || !safe(apiUrl)) return null;
    return {
      secretKey,
      webhookSecret,
      live,
      appUrl: appUrl.origin,
      ownerId: Number(ownerId),
      fingerprint: crypto.createHash('sha256').update(secretKey).digest('hex'),
    };
  } catch {
    return null;
  }
}
function safeCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'checkout.paymongo.com' &&
      !url.username &&
      !url.password &&
      !url.port
    );
  } catch {
    return false;
  }
}
function verifySignature(body, header, config, now = Date.now()) {
  if (!Buffer.isBuffer(body) || typeof header !== 'string') return false;
  const parts = {};
  for (const piece of header.split(',')) {
    const [key, value] = piece.trim().split('=');
    if (Object.hasOwn(parts, key)) return false;
    parts[key] = value;
  }
  const signature = parts[config.live ? 'li' : 'te'];
  if (
    !/^\d+$/.test(parts.t || '') ||
    Math.abs(now / 1000 - Number(parts.t)) > 300 ||
    !/^[a-f0-9]{64}$/i.test(signature || '')
  )
    return false;
  const expected = crypto
    .createHmac('sha256', config.webhookSecret)
    .update(`${parts.t}.`)
    .update(body)
    .digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
async function api(config, path, payload, idempotencyKey) {
  if (config.linkedAccountId && !accountId(config.linkedAccountId))
    throw new Error('Invalid linked account.');
  const base = /^\/v2\/(accounts|linking_requests)(\/|\?|$)/.test(path)
    ? 'https://accounts-api.paymongo.com'
    : 'https://api.paymongo.com';
  const response = await fetch(`${base}${path}`, {
    method: payload ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.secretKey}:`).toString('base64')}`,
      'Content-Type': 'application/json',
      ...(config.linkedAccountId ? { 'Account-ID': config.linkedAccountId } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok)
    throw Object.assign(new Error('Payment provider unavailable.'), {
      providerStatus: response.status,
    });
  return (await response.json()).data;
}
function validateSession(session, attempt) {
  const attrs = session?.attributes;
  if (
    !/^cs_[A-Za-z0-9]+$/.test(session?.id || '') ||
    session.type !== 'checkout_session' ||
    !attrs ||
    attrs.livemode !== attempt.livemode ||
    attrs.reference_number !== attempt.id ||
    (attempt.session_id && attempt.session_id !== session.id)
  )
    throw new Error('Checkout identity mismatch.');
  const items = attrs.line_items;
  if (
    attempt.linked_account_id &&
    (attrs.metadata?.PYM_executed_for !== attempt.linked_account_id ||
      attrs.metadata?.PYM_requested_by !== attempt.parent_account_id)
  )
    throw new Error('Linked payee mismatch.');
  if (
    !Array.isArray(items) ||
    items.length !== 1 ||
    items[0].currency !== 'PHP' ||
    items[0].quantity !== 1 ||
    Number(items[0].amount) !== Number(attempt.amount_minor)
  )
    throw new Error('Checkout amount mismatch.');
  const paid = (attrs.payments || []).filter((payment) => payment.attributes?.status === 'paid');
  if (paid.length > 1) throw new Error('Multiple paid transactions require reconciliation.');
  if (paid.length) {
    const payment = paid[0],
      value = payment.attributes;
    if (
      !/^pay_[A-Za-z0-9]+$/.test(payment.id || '') ||
      value.currency !== 'PHP' ||
      Number(value.amount) !== Number(attempt.amount_minor) ||
      value.source?.type !== 'gcash' ||
      (value.livemode !== undefined && value.livemode !== attempt.livemode)
    )
      throw new Error('Payment verification mismatch.');
    return { status: 'paid', paymentId: payment.id };
  }
  if (attrs.status === 'expired') return { status: 'failed' };
  return { status: 'pending' };
}
module.exports = {
  ownerConfig,
  platformConfig,
  childConfig,
  accountId,
  safeCheckoutUrl,
  verifySignature,
  api,
  validateSession,
};

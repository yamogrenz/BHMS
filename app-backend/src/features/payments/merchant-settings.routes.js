const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const provider = require('./paymongo');
const vault = require('./credential-vault');
const { storedAccount, resolveOwnerConfig, webhookUrl } = require('./merchant-config');
const { merchantMutationLimit } = require('./merchant-rate-limit');
const router = express.Router();
const ownerOnly = (req, res, next) => req.user.role === 'owner' ? next() : res.status(403).json({ message: 'Only property owners can configure their own merchant account.' });
const fingerprint = value => crypto.createHash('sha256').update(value).digest('hex');
async function summary(ownerId) {
  const stored = await storedAccount(ownerId);
  const config = await resolveOwnerConfig(ownerId);
  const url = webhookUrl(ownerId);
  const prefix = `PAYMONGO_OWNER_${Number(ownerId)}`;
  const urlsReady = !!provider.ownerConfig(ownerId,{ ...process.env,[`${prefix}_SECRET_KEY`]:'sk_test_configurationCheck',[`${prefix}_WEBHOOK_SECRET`]:'configuration-check' });
  return { ownerId: Number(ownerId), connected: !!config,
    saved: !!stored?.active, source: stored?.owner_id ? 'owner' : config ? 'server' : null,
    mode: config ? config.live ? 'live' : 'test' : stored?.active ? stored.livemode ? 'live' : 'test' : null,
    verifiedAt: stored?.verified_at || null, webhookUrl: url,
    canConfigure: !!url && urlsReady && vault.storageAvailable(), liveAllowed: process.env.PAYMONGO_LIVE_ENABLED === 'true',
    setupMessage: !url || !urlsReady ? 'The administrator must configure PUBLIC_APP_URL and the public HTTPS PUBLIC_API_URL before connecting.' : !vault.storageAvailable() ? 'The administrator must configure secure payment credential storage before connecting.' : null };
}
router.get('/', authenticateToken, ownerOnly, async (req, res) => {
  try { res.set('Cache-Control','no-store'); res.json(await summary(req.user.sub)); }
  catch { res.status(503).json({ message: 'Could not load merchant settings. Check the payment migration and try again.' }); }
});
function safeTransport(req) {
  return req.secure || (process.env.NODE_ENV !== 'production' && ['localhost','127.0.0.1','[::1]'].includes(req.hostname) && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress));
}
async function authenticatedOwner(req) {
  const user = (await db.query("SELECT id,password_hash FROM users WHERE id=$1 AND role='owner' AND is_active=TRUE", [req.user.sub])).rows[0];
  return user && typeof req.body.password === 'string' && req.body.password.length <= 200 && await bcrypt.compare(req.body.password,user.password_hash) ? user : null;
}
router.post('/', authenticateToken, ownerOnly, merchantMutationLimit, async (req, res) => {
  res.set('Cache-Control','no-store');
  if (!safeTransport(req)) return res.status(400).json({ message: 'Merchant credentials must be submitted over HTTPS.' });
  const key = typeof req.body.secretKey === 'string' ? req.body.secretKey.trim() : '';
  if (!/^sk_(test|live)_[A-Za-z0-9]{8,200}$/.test(key) || req.body.ownsAccount !== true)
    return res.status(400).json({ message: 'Enter your PayMongo secret key and confirm that this is your own merchant account.' });
  const live = key.startsWith('sk_live_'), url = webhookUrl(req.user.sub);
  if (!url || !vault.storageAvailable()) return res.status(503).json({ message: 'The administrator must configure the public HTTPS webhook origin and secure credential storage first.' });
  const prefix = `PAYMONGO_OWNER_${Number(req.user.sub)}`;
  // Validate global URL/live configuration without storing or exposing the credential.
  if (!provider.ownerConfig(req.user.sub,{ ...process.env,[`${prefix}_SECRET_KEY`]:key,[`${prefix}_WEBHOOK_SECRET`]:'validation-placeholder' }))
    return res.status(400).json({ message: 'Use a test key while live checkout is disabled. The administrator must also configure PUBLIC_APP_URL and PUBLIC_API_URL.' });
  let client;
  try {
    const user = await authenticatedOwner(req);
    if (!user) return res.status(403).json({ message: 'Your current account password is incorrect or your owner account is inactive.' });
    const hooks = await provider.api({ secretKey:key },'/v1/webhooks');
    const hook = Array.isArray(hooks) && hooks.find(value => value.type === 'webhook' && value.attributes?.url === url &&
      value.attributes.status === 'enabled' && value.attributes.livemode === live && value.attributes.events?.includes('checkout_session.payment.paid'));
    const signingSecret = hook?.attributes?.secret_key;
    if (!hook || typeof signingSecret !== 'string' || !signingSecret.length)
      return res.status(400).json({ message: 'In your PayMongo dashboard, create or enable the displayed webhook URL for checkout_session.payment.paid in the matching mode, then connect again.' });
    const encrypted = vault.seal(req.user.sub,{ secretKey:key,webhookSecret:signingSecret });
    client = await db.connect(); await client.query('BEGIN');
    const locked = (await client.query("SELECT id,password_hash FROM users WHERE id=$1 AND role='owner' AND is_active=TRUE FOR UPDATE", [req.user.sub])).rows[0];
    if (!locked || locked.password_hash !== user.password_hash) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Your account changed. Sign in again before connecting.' }); }
    const held = (await client.query(`SELECT a.credential_fingerprint FROM payment_gateway_attempts a JOIN payments p ON p.id=a.payment_id
      WHERE a.owner_id=$1 AND p.payment_status='pending'`, [req.user.sub])).rows;
    if (held.some(row => row.credential_fingerprint !== fingerprint(key))) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Pending checkouts belong to the existing merchant account. Reconcile them before switching accounts.' }); }
    await client.query(`INSERT INTO owner_payment_accounts(owner_id,encrypted_credentials,credential_fingerprint,livemode,active,verified_at)
      VALUES($1,$2,$3,$4,TRUE,CURRENT_TIMESTAMP) ON CONFLICT(owner_id) DO UPDATE SET encrypted_credentials=EXCLUDED.encrypted_credentials,
      credential_fingerprint=EXCLUDED.credential_fingerprint,livemode=EXCLUDED.livemode,active=TRUE,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`,
      [req.user.sub,encrypted,fingerprint(key),live]);
    await client.query('COMMIT');
    client.release(); client = null;
    res.json(await summary(req.user.sub));
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    res.status(error.code === '23505' ? 409 : 502).json({ message: error.code === '23505' ? 'This merchant key is already connected to another owner. Connect your own account.' : 'Could not verify and connect your merchant account. Check your key and webhook setup; no checkout or charge was created.' });
  } finally { client?.release(); }
});
router.delete('/', authenticateToken, ownerOnly, merchantMutationLimit, async (req, res) => {
  res.set('Cache-Control','no-store');
  if (!safeTransport(req)) return res.status(400).json({ message: 'Use HTTPS to change merchant settings.' });
  let client;
  try {
    const user = await authenticatedOwner(req);
    if (!user) return res.status(403).json({ message: 'Confirm your current account password to disconnect.' });
    client = await db.connect(); await client.query('BEGIN');
    const locked = (await client.query("SELECT id,password_hash FROM users WHERE id=$1 AND role='owner' AND is_active=TRUE FOR UPDATE", [req.user.sub])).rows[0];
    if (!locked || locked.password_hash !== user.password_hash) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Your account changed. Sign in again.' }); }
    const pending = await client.query(`SELECT a.id FROM payment_gateway_attempts a JOIN payments p ON p.id=a.payment_id WHERE a.owner_id=$1 AND p.payment_status='pending'`, [req.user.sub]);
    if (pending.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Reconcile pending checkouts before disconnecting your merchant account.' }); }
    // A disabled row deliberately suppresses any old environment-configured fallback.
    await client.query(`INSERT INTO owner_payment_accounts(owner_id,active) VALUES($1,FALSE)
      ON CONFLICT(owner_id) DO UPDATE SET active=FALSE,encrypted_credentials=NULL,updated_at=CURRENT_TIMESTAMP`, [req.user.sub]);
    await client.query('COMMIT'); client.release(); client = null; res.json(await summary(req.user.sub));
  } catch { if (client) await client.query('ROLLBACK').catch(() => {}); res.status(500).json({ message: 'Could not disconnect the merchant account.' }); }
  finally { client?.release(); }
});
module.exports = router;

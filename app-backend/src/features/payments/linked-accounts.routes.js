const express = require('express');
const bcrypt = require('bcrypt');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const provider = require('./paymongo');
const linked = require('./linked-accounts');
const { positiveId } = require('./payment-fields');
const { merchantMutationLimit } = require('./merchant-rate-limit');
const router = express.Router();
const only = (role) => (req, res, next) =>
  req.user.role === role
    ? next()
    : res.status(403).json({ message: `This action requires an ${role} account.` });
const respondError = (res, error) =>
  res
    .status(error.status || 502)
    .json({
      message:
        error.publicMessage ||
        'PayMongo could not confirm the linked account. No charge was created.',
    });
const safeTransport = (req) =>
  req.secure ||
  (process.env.NODE_ENV !== 'production' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress));
async function confirmAccount(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (!safeTransport(req))
    return res.status(400).json({ message: 'Use HTTPS to manage payment connections.' });
  try {
    const user = (
      await db.query(
        'SELECT id,password_hash FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE',
        [req.user.sub, req.user.role],
      )
    ).rows[0];
    if (
      !user ||
      typeof req.body?.password !== 'string' ||
      req.body.password.length > 200 ||
      !(await bcrypt.compare(req.body.password, user.password_hash))
    )
      return res.status(403).json({ message: 'Confirm your current KALIrent password.' });
    next();
  } catch (error) {
    respondError(res, error);
  }
}
router.get('/', authenticateToken, only('owner'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await linked.summary(req.user.sub));
  } catch (error) {
    respondError(res, error);
  }
});
router.get('/owners', authenticateToken, only('admin'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const owners = (
      await db.query(
        "SELECT id,full_name,email FROM users WHERE role='owner' AND is_active=TRUE ORDER BY full_name,id",
      )
    ).rows;
    const platform = provider.platformConfig();
    res.json({
      configured: !!platform,
      live: !!platform?.live,
      webhookUrl: platform?.apiUrl.startsWith('https:')
        ? `${platform.apiUrl}/api/payments/webhooks/paymongo/platform`
        : null,
      owners: await Promise.all(
        owners.map(async (owner) => ({
          id: owner.id,
          name: owner.full_name,
          email: owner.email,
          connection: await linked.summary(owner.id),
        })),
      ),
    });
  } catch (error) {
    respondError(res, error);
  }
});
router.post(
  '/',
  authenticateToken,
  only('owner'),
  merchantMutationLimit,
  confirmAccount,
  async (req, res) => {
    if (
      req.body.consent !== true ||
      req.body.secretKey !== undefined ||
      req.body.linkedAccountId !== undefined ||
      req.body.ownerId !== undefined
    )
      return res
        .status(400)
        .json({
          message:
            'Approve linking your registered owner account. No merchant API key or recipient account ID is required.',
        });
    try {
      res.json(await linked.inviteOwner(req.user.sub));
    } catch (error) {
      respondError(res, error);
    }
  },
);
router.post(
  '/refresh',
  authenticateToken,
  only('owner'),
  merchantMutationLimit,
  async (req, res) => {
    if (!safeTransport(req))
      return res.status(400).json({ message: 'Use HTTPS to check your payment connection.' });
    try {
      res.set('Cache-Control', 'no-store');
      res.json(await linked.refreshOwner(req.user.sub));
    } catch (error) {
      respondError(res, error);
    }
  },
);
for (const action of ['invite', 'refresh'])
  router.post(
    `/owners/:ownerId/${action}`,
    authenticateToken,
    only('admin'),
    merchantMutationLimit,
    confirmAccount,
    async (req, res) => {
      if (!positiveId(req.params.ownerId) || (action === 'invite' && req.body.consent !== true))
        return res
          .status(400)
          .json({ message: 'Select an owner and confirm the platform action.' });
      try {
        res.json(
          action === 'invite'
            ? await linked.inviteOwner(Number(req.params.ownerId))
            : await linked.refreshOwner(Number(req.params.ownerId), req.body.invitationId),
        );
      } catch (error) {
        respondError(res, error);
      }
    },
  );
router.delete(
  '/',
  authenticateToken,
  only('owner'),
  merchantMutationLimit,
  confirmAccount,
  async (req, res) => {
    const platform = provider.platformConfig();
    if (!platform)
      return res.status(503).json({ message: 'The platform configuration is unavailable.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.sub]);
      const pending = await client.query(
        `SELECT a.id FROM payment_gateway_attempts a JOIN payments p ON p.id=a.payment_id WHERE a.owner_id=$1 AND p.payment_status='pending'`,
        [req.user.sub],
      );
      if (pending.rowCount)
        throw linked.fail('Reconcile pending rent checkouts before disabling online payments.');
      await client.query(
        'UPDATE owner_linked_payment_accounts SET active=FALSE,updated_at=CURRENT_TIMESTAMP WHERE owner_id=$1 AND livemode=$2',
        [req.user.sub, platform.live],
      );
      await client.query('COMMIT');
      client.release();
      client = null;
      res.json(await linked.summary(req.user.sub));
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      respondError(res, error);
    } finally {
      client?.release();
    }
  },
);
router.post(
  '/enable',
  authenticateToken,
  only('owner'),
  merchantMutationLimit,
  confirmAccount,
  async (req, res) => {
    const platform = provider.platformConfig();
    if (!platform || req.body.consent !== true)
      return res
        .status(400)
        .json({ message: 'Confirm enabling your existing linked payment account.' });
    try {
      await db.query(
        'UPDATE owner_linked_payment_accounts SET active=TRUE,gcash_enabled=FALSE,updated_at=CURRENT_TIMESTAMP WHERE owner_id=$1 AND livemode=$2',
        [req.user.sub, platform.live],
      );
      res.json(await linked.refreshOwner(req.user.sub));
    } catch (error) {
      respondError(res, error);
    }
  },
);
module.exports = router;

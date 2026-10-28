const { db } = require('../../shared/http-helpers');
const provider = require('./paymongo');
const vault = require('./credential-vault');
const { positiveId } = require('./payment-fields');

const invitationId = (value) => /^lr_[A-Za-z0-9]{6,100}$/.test(value || '');
const normalizeEmail = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();
const fail = (message, status = 409) =>
  Object.assign(new Error(message), { status, publicMessage: message });
async function storedLinkedAccount(ownerId, live, connection = db) {
  if (!positiveId(ownerId)) return null;
  return (
    (
      await connection.query(
        'SELECT * FROM owner_linked_payment_accounts WHERE owner_id=$1 AND livemode=$2',
        [Number(ownerId), live],
      )
    ).rows[0] || null
  );
}
function childWebhookUrl(ownerId, live, platform = provider.platformConfig()) {
  if (!platform || !positiveId(ownerId) || !platform.apiUrl.startsWith('https:')) return null;
  return `${platform.apiUrl}/api/payments/webhooks/paymongo/linked/${Number(ownerId)}/${live ? 'live' : 'test'}`;
}
function configFromRow(row, platform, ready = true) {
  if (
    !row ||
    !platform ||
    row.parent_account_id !== platform.parentAccountId ||
    row.livemode !== platform.live ||
    (ready &&
      (!row.active ||
        row.invitation_status !== 'accepted' ||
        row.activation_status !== 'activated' ||
        !row.gcash_enabled)) ||
    !row.encrypted_webhook_secret
  )
    return null;
  const config = provider.childConfig(platform, row.linked_account_id, row.owner_id);
  if (!config) return null;
  try {
    const saved = vault.unseal(row.owner_id, row.encrypted_webhook_secret);
    if (
      saved.linkedAccountId !== row.linked_account_id ||
      saved.parentAccountId !== row.parent_account_id ||
      saved.live !== row.livemode ||
      !saved.webhookSecret
    )
      return null;
    return { ...config, webhookSecret: saved.webhookSecret };
  } catch {
    return null;
  }
}
async function resolveLinkedConfig(ownerId, connection = db) {
  const platform = provider.platformConfig();
  if (!platform) return null;
  return configFromRow(await storedLinkedAccount(ownerId, platform.live, connection), platform);
}
function publicSummary(row, platform, ownerId) {
  const config = configFromRow(row, platform);
  const signupUrl =
    row?.invitation_status === 'pending' && invitationId(row.invitation_id)
      ? `https://dashboard.paymongo.com/signup?email=${encodeURIComponent(row.invitation_email)}&invitation_code=${encodeURIComponent(row.invitation_id)}`
      : null;
  return {
    ownerId: Number(ownerId),
    connected: !!config,
    saved: !!row,
    source: 'platform',
    mode: platform ? (platform.live ? 'live' : 'test') : null,
    invitationStatus: row?.invitation_status || null,
    linkedAccountId: row?.linked_account_id || null,
    activationStatus: row?.activation_status || null,
    gcashEnabled: !!row?.gcash_enabled,
    active: !!row?.active,
    signupUrl,
    verifiedAt: row?.verified_at || null,
    canConfigure:
      !!platform &&
      platform.live &&
      !!platform.webhookSecret &&
      !!childWebhookUrl(ownerId, platform.live, platform) &&
      vault.storageAvailable(),
    liveAllowed: process.env.PAYMONGO_LIVE_ENABLED === 'true',
    setupMessage: !platform
      ? 'The administrator must configure the KALIrent PayMongo platform account.'
      : !platform.live
        ? 'PayMongo invitations are live-only. Sandbox checkout requires an existing provider-authorized test linked account.'
        : !platform.webhookSecret
          ? 'The administrator must configure the platform invitation webhook.'
          : !vault.storageAvailable()
            ? 'The administrator must configure secure webhook signing-secret storage.'
            : row?.invitation_status === 'unknown' || row?.invitation_status === 'creating'
              ? 'Invitation creation is awaiting reconciliation. Ask the administrator to verify the existing PayMongo invitation; do not create another.'
              : row?.invitation_status === 'accepted' && row.activation_status !== 'activated'
                ? 'Complete PayMongo merchant onboarding and verification, then check your connection.'
                : row?.activation_status === 'activated' && !row.gcash_enabled
                  ? 'Request GCash activation in your PayMongo dashboard, then check your connection.'
                  : null,
  };
}
async function summary(ownerId) {
  const platform = provider.platformConfig();
  return publicSummary(
    platform ? await storedLinkedAccount(ownerId, platform.live) : null,
    platform,
    ownerId,
  );
}
function validateInvitation(invitation, row, platform) {
  if (
    invitation?.id !== row.invitation_id ||
    invitation.parent_account_id !== platform.parentAccountId ||
    invitation.request_type !== 'association' ||
    invitation.account_type !== 'merchant' ||
    normalizeEmail(invitation.email) !== normalizeEmail(row.invitation_email) ||
    !['pending', 'accepted', 'declined', 'cancelled'].includes(invitation.status) ||
    (invitation.livemode !== undefined && invitation.livemode !== platform.live)
  )
    throw fail('PayMongo invitation does not match this owner or platform.');
  if (
    invitation.status === 'accepted' &&
    (!provider.accountId(invitation.child_account_id) ||
      invitation.child_account_id === platform.parentAccountId)
  )
    throw fail('PayMongo has not provided a valid linked merchant account.');
  if (row.linked_account_id && invitation.child_account_id !== row.linked_account_id)
    throw fail('The linked payment recipient changed. Contact the administrator.');
}
async function inviteOwner(ownerId) {
  const platform = provider.platformConfig();
  if (
    !platform?.live ||
    !platform.webhookSecret ||
    !childWebhookUrl(ownerId, true, platform) ||
    !vault.storageAvailable()
  )
    throw fail(
      'The administrator must enable live platform onboarding and configure its webhooks first.',
      503,
    );
  const owner = (
    await db.query("SELECT id,email FROM users WHERE id=$1 AND role='owner' AND is_active=TRUE", [
      ownerId,
    ])
  ).rows[0];
  if (!owner || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email || ''))
    throw fail('An active owner with a valid registered email is required.', 400);
  // Claim once before calling PayMongo. A timeout must never cause an automatic duplicate invitation.
  const claimed = await db.query(
    `INSERT INTO owner_linked_payment_accounts(owner_id,livemode,parent_account_id,invitation_email)
    VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,livemode) DO NOTHING RETURNING *`,
    [ownerId, platform.live, platform.parentAccountId, owner.email],
  );
  if (!claimed.rowCount) {
    const current = await storedLinkedAccount(ownerId, platform.live);
    if (
      current?.parent_account_id !== platform.parentAccountId ||
      !['pending', 'accepted'].includes(current?.invitation_status)
    )
      throw fail('An invitation already exists or needs administrator reconciliation.');
    return publicSummary(current, platform, ownerId);
  }
  try {
    const payload = { invites: [{ email: owner.email, account_type: 'merchant' }] };
    if (process.env.PAYMONGO_LINK_POLICY_SELECTION) {
      payload.policy_selection = JSON.parse(process.env.PAYMONGO_LINK_POLICY_SELECTION);
      if (
        !payload.policy_selection ||
        typeof payload.policy_selection !== 'object' ||
        Array.isArray(payload.policy_selection)
      )
        throw new Error('Invalid policy configuration');
    }
    const result = await provider.api(platform, '/v2/linking_requests/invites', payload);
    const invitation =
      result?.results?.length === 1 &&
      result.results[0].success === true &&
      result.results[0].linking_request;
    if (!invitationId(invitation?.id)) throw new Error('Invitation not confirmed');
    const row = { ...claimed.rows[0], invitation_id: invitation.id };
    validateInvitation(invitation, row, platform);
    await db.query(
      `UPDATE owner_linked_payment_accounts SET invitation_id=$3,invitation_status=$4,updated_at=CURRENT_TIMESTAMP WHERE owner_id=$1 AND livemode=$2`,
      [ownerId, platform.live, invitation.id, invitation.status],
    );
    return summary(ownerId);
  } catch {
    await db.query(
      "UPDATE owner_linked_payment_accounts SET invitation_status='unknown',updated_at=CURRENT_TIMESTAMP WHERE owner_id=$1 AND livemode=$2",
      [ownerId, platform.live],
    );
    throw fail(
      'PayMongo did not confirm the invitation. Ask the administrator to reconcile it before trying again.',
      502,
    );
  }
}
async function refreshOwner(ownerId, recoveredInvitationId) {
  const platform = provider.platformConfig();
  if (!platform) throw fail('The KALIrent platform account is not configured.', 503);
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const row = (
      await client.query(
        'SELECT * FROM owner_linked_payment_accounts WHERE owner_id=$1 AND livemode=$2 FOR UPDATE',
        [ownerId, platform.live],
      )
    ).rows[0];
    if (!row || row.parent_account_id !== platform.parentAccountId)
      throw fail('No invitation exists for this owner in the current platform mode.');
    if (recoveredInvitationId) {
      if (
        !invitationId(recoveredInvitationId) ||
        (row.invitation_id && row.invitation_id !== recoveredInvitationId)
      )
        throw fail('An existing invitation cannot be replaced.');
      row.invitation_id = recoveredInvitationId;
    }
    if (!invitationId(row.invitation_id))
      throw fail('Ask the administrator to reconcile the invitation ID in PayMongo.');
    const invitation = await provider.api(
      platform,
      `/v2/linking_requests/${encodeURIComponent(row.invitation_id)}`,
    );
    validateInvitation(invitation, row, platform);
    row.invitation_status = invitation.status;
    row.gcash_enabled = false;
    if (invitation.status === 'accepted') {
      row.linked_account_id = invitation.child_account_id;
      const account = await provider.api(
        platform,
        `/v2/accounts/${encodeURIComponent(row.linked_account_id)}`,
      );
      if (
        account?.id !== row.linked_account_id ||
        account.type !== 'merchant' ||
        !['activated', 'pending', 'declined'].includes(account.activation_status)
      )
        throw fail('PayMongo merchant verification could not be confirmed.');
      row.activation_status = account.activation_status;
      const child = provider.childConfig(platform, row.linked_account_id, ownerId);
      if (row.activation_status === 'activated') {
        const methods = await provider.api(child, '/v1/merchants/capabilities/payment_methods');
        if (!Array.isArray(methods) || methods.some((method) => typeof method !== 'string'))
          throw fail('PayMongo payment capabilities could not be confirmed.');
        row.gcash_enabled = methods.includes('gcash');
      }
      // Child payment/capability events are not delivered to the parent's webhook.
      if (row.active) {
        const url = childWebhookUrl(ownerId, platform.live, platform);
        if (!url) throw fail('A public HTTPS payment webhook is required.', 503);
        const hooks = await provider.api(child, '/v1/webhooks');
        if (!Array.isArray(hooks))
          throw fail('PayMongo webhook configuration could not be confirmed.');
        const events = [
          'checkout_session.payment.paid',
          'merchant.activated',
          'merchant.declined',
          'capability_request.completed',
          'capability_request.declined',
        ];
        let hook = hooks.find(
          (h) =>
            h.type === 'webhook' &&
            h.attributes?.url === url &&
            h.attributes.status === 'enabled' &&
            h.attributes.livemode === platform.live &&
            events.every((event) => h.attributes.events?.includes(event)),
        );
        if (!hook)
          hook = await provider.api(child, '/v1/webhooks', {
            data: { attributes: { url, events } },
          });
        if (
          hook?.type !== 'webhook' ||
          hook.attributes?.url !== url ||
          hook.attributes.livemode !== platform.live ||
          hook.attributes.status !== 'enabled' ||
          !events.every((event) => hook.attributes.events?.includes(event)) ||
          !hook.attributes.secret_key
        )
          throw fail('The linked merchant webhook could not be verified.');
        row.encrypted_webhook_secret = vault.seal(ownerId, {
          webhookSecret: hook.attributes.secret_key,
          linkedAccountId: row.linked_account_id,
          parentAccountId: platform.parentAccountId,
          live: platform.live,
        });
        row.webhook_id = hook.id;
      }
    }
    await client.query(
      `UPDATE owner_linked_payment_accounts SET invitation_id=$3,invitation_status=$4,linked_account_id=$5,
      activation_status=$6,gcash_enabled=$7,encrypted_webhook_secret=$8,webhook_id=$9,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
      WHERE owner_id=$1 AND livemode=$2`,
      [
        ownerId,
        platform.live,
        row.invitation_id,
        row.invitation_status,
        row.linked_account_id || null,
        row.activation_status || null,
        row.gcash_enabled,
        row.encrypted_webhook_secret || null,
        row.webhook_id || null,
      ],
    );
    await client.query('COMMIT');
    return publicSummary(row, platform, ownerId);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    await (client || db)
      .query(
        'UPDATE owner_linked_payment_accounts SET gcash_enabled=FALSE,updated_at=CURRENT_TIMESTAMP WHERE owner_id=$1 AND livemode=$2',
        [ownerId, platform.live],
      )
      .catch(() => {});
    throw error;
  } finally {
    client?.release();
  }
}
async function platformWebhook(req, res) {
  const platform = provider.platformConfig();
  if (
    !platform?.webhookSecret ||
    !provider.verifySignature(req.body, req.get('Paymongo-Signature'), platform)
  )
    return res.status(401).json({ message: 'Invalid webhook signature.' });
  try {
    const envelope = JSON.parse(req.body.toString('utf8'));
    const event = envelope.data?.attributes || envelope.data;
    if (event?.livemode !== platform.live)
      return res.status(400).json({ message: 'Payment mode mismatch.' });
    if (
      ![
        'linking_request.accepted',
        'linking_request.declined',
        'linking_request.cancelled',
      ].includes(event.type)
    )
      return res.json({ received: true });
    const value = event.data;
    if (!invitationId(value?.id) || value.parent_account_id !== platform.parentAccountId)
      return res.status(400).json({ message: 'Invitation scope mismatch.' });
    const row = (
      await db.query(
        'SELECT owner_id FROM owner_linked_payment_accounts WHERE invitation_id=$1 AND parent_account_id=$2 AND livemode=$3',
        [value.id, platform.parentAccountId, platform.live],
      )
    ).rows[0];
    if (!row)
      return res
        .status(503)
        .json({ message: 'Invitation is awaiting reconciliation. Retry delivery.' });
    await refreshOwner(row.owner_id);
    res.json({ received: true });
  } catch {
    res.status(503).json({ message: 'Linked account verification is pending. Retry delivery.' });
  }
}
module.exports = {
  storedLinkedAccount,
  resolveLinkedConfig,
  configFromRow,
  childWebhookUrl,
  summary,
  inviteOwner,
  refreshOwner,
  platformWebhook,
  fail,
};

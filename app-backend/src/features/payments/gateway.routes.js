const express = require('express');
const { randomUUID } = require('crypto');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { positiveId, cents } = require('./payment-fields');
const provider = require('./paymongo');
const {
  resolveOwnerConfig,
  resolveAttemptConfig,
  resolveLegacyOwnerConfig,
} = require('./merchant-config');
const linked = require('./linked-accounts');
const router = express.Router();
const uuid = (value) =>
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value || '');
const attemptSelect = `SELECT a.*,p.payment_status,p.booking_id FROM payment_gateway_attempts a
  JOIN payments p ON p.id=a.payment_id`;
const publicAttempt = (attempt) => ({
  attemptId: attempt.id,
  paymentId: attempt.payment_id,
  paymentStatus: attempt.payment_status,
  testMode: !attempt.livemode,
  checkoutUrl: attempt.payment_status === 'pending' ? attempt.checkout_url : null,
});

// Re-read from the owner's authenticated provider API; never trust a redirect or a client-supplied status.
async function reconcile(attempt, config, sessionId = attempt.session_id) {
  if (attempt.credential_fingerprint !== config.fingerprint || attempt.livemode !== config.live)
    throw new Error('Merchant credentials changed; reconciliation required.');
  if (
    (attempt.linked_account_id || null) !== (config.linkedAccountId || null) ||
    (attempt.parent_account_id || null) !== (config.parentAccountId || null)
  )
    throw new Error('Payment recipient changed.');
  if (!/^cs_[A-Za-z0-9]+$/.test(sessionId || '')) return attempt;
  const session = await provider.api(
    config,
    `/v1/checkout_sessions/${encodeURIComponent(sessionId)}`,
  );
  if (session?.id !== sessionId) throw new Error('Provider session identity mismatch.');
  const result = provider.validateSession(session, attempt);
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const locked = (
      await client.query(`${attemptSelect} WHERE a.id=$1 FOR UPDATE OF a,p`, [attempt.id])
    ).rows[0];
    if (!locked) throw new Error('Checkout no longer exists.');
    if (
      locked.credential_fingerprint !== config.fingerprint ||
      Number(locked.owner_id) !== Number(attempt.owner_id) ||
      (locked.linked_account_id || null) !== (config.linkedAccountId || null) ||
      (locked.parent_account_id || null) !== (config.parentAccountId || null)
    )
      throw new Error('Locked checkout recipient mismatch.');
    provider.validateSession(session, locked);
    await client.query(
      `UPDATE payment_gateway_attempts SET session_id=$2,checkout_url=$3,creating_at=NULL WHERE id=$1`,
      [
        attempt.id,
        session.id,
        provider.safeCheckoutUrl(session.attributes.checkout_url)
          ? session.attributes.checkout_url
          : null,
      ],
    );
    if (locked.payment_status === 'pending' && result.status !== 'pending') {
      await client.query(
        `UPDATE payments SET payment_status=$2,provider_session_id=$3,provider_payment_id=$4,
        reference_number=COALESCE($4,reference_number),paid_at=CASE WHEN $2='paid' THEN CURRENT_TIMESTAMP ELSE NULL END,
        reviewed_at=CURRENT_TIMESTAMP,review_note=$5 WHERE id=$1 AND payment_status='pending'`,
        [
          attempt.payment_id,
          result.status,
          session.id,
          result.paymentId || null,
          result.status === 'paid'
            ? 'Automatically verified by PayMongo.'
            : 'The provider confirmed that this checkout expired without payment.',
        ],
      );
      locked.payment_status = result.status;
    }
    await client.query('COMMIT');
    return { ...locked, session_id: session.id, checkout_url: session.attributes.checkout_url };
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    throw error;
  } finally {
    client?.release();
  }
}

router.post('/checkout', authenticateToken, async (req, res) => {
  if (req.user.role !== 'tenant')
    return res.status(403).json({ message: 'Only tenants can start a rent checkout.' });
  if (req.body.approvalConfirmed !== true)
    return res
      .status(400)
      .json({
        message:
          'Review the selected month and approve this one-time GCash payment before continuing.',
      });
  const { bookingId, rentMonth } = req.body;
  if (
    !positiveId(bookingId) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(rentMonth || '') ||
    rentMonth.startsWith('0000')
  )
    return res.status(400).json({ message: 'Choose a valid room and rent month.' });
  let client, attempt, config;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const room = (
      await client.query(
        `SELECT l.monthly_rate,bh.owner_id,bh.name,r.room_number,
      to_char(l.start_date,'YYYY-MM') AS start_month,to_char(l.end_date,'YYYY-MM') AS end_month
      FROM bookings b JOIN leases l ON l.booking_id=b.id JOIN rooms r ON r.id=b.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE b.id=$1 AND b.tenant_id=$2
      AND b.status IN ('confirmed','checked_in') AND l.status='active' FOR UPDATE OF b,l,bh`,
        [Number(bookingId), req.user.sub],
      )
    ).rows[0];
    let error;
    if (room) await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [room.owner_id]);
    if (!room || !Number.isSafeInteger(cents(room.monthly_rate)) || cents(room.monthly_rate) < 100)
      error = 'Choose your own room with an active lease and a valid monthly fee.';
    else if (rentMonth < room.start_month || (room.end_month && rentMonth > room.end_month))
      error = 'Choose a rent month within your lease dates.';
    else if (!(config = await resolveOwnerConfig(room.owner_id, client)))
      error = 'Online GCash is not configured for this owner yet. No money was charged.';
    if (error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: error });
    }
    const existing = (
      await client.query(
        `SELECT p.id,p.payment_status,p.payment_provider,a.id AS attempt_id
      FROM payments p LEFT JOIN payment_gateway_attempts a ON a.payment_id=p.id WHERE p.booking_id=$1
      AND p.rent_month=$2::date AND p.submitted_by_role='tenant' AND p.payment_for='rent'
      AND p.payment_status IN ('pending','paid') AND COALESCE(p.gateway_livemode,true)=$3`,
        [Number(bookingId), `${rentMonth}-01`, config.live],
      )
    ).rows[0];
    if (existing) {
      if (!existing.attempt_id || existing.payment_status === 'paid') {
        await client.query('ROLLBACK');
        return res
          .status(409)
          .json({
            message:
              'A payment for this rent month is already submitted or paid. Check your records.',
          });
      }
      attempt = (await client.query(`${attemptSelect} WHERE a.id=$1`, [existing.attempt_id]))
        .rows[0];
      if (
        Number(attempt.owner_id) !== Number(room.owner_id) ||
        attempt.credential_fingerprint !== config.fingerprint ||
        attempt.linked_account_id !== config.linkedAccountId ||
        attempt.parent_account_id !== config.parentAccountId ||
        Number(attempt.amount_minor) !== cents(room.monthly_rate)
      ) {
        await client.query('ROLLBACK');
        return res
          .status(409)
          .json({
            message:
              'The property owner changed. Contact the owner about the existing checkout before paying again.',
          });
      }
      await client.query(
        'UPDATE payment_gateway_attempts SET approved_at=COALESCE(approved_at,CURRENT_TIMESTAMP) WHERE id=$1',
        [attempt.id],
      );
    } else {
      const id = randomUUID();
      const payment = (
        await client.query(
          `INSERT INTO payments(booking_id,amount,payment_for,payment_method,
        payment_status,submitted_by_role,rent_month,payment_provider,gateway_livemode,reference_number)
        VALUES($1,$2,'rent','gcash','pending','tenant',$3::date,'paymongo',$4,$5) RETURNING id`,
          [Number(bookingId), room.monthly_rate, `${rentMonth}-01`, config.live, id],
        )
      ).rows[0];
      const returnUrl = (outcome) =>
        `${config.appUrl}/dashboard?tab=payments&checkout=${id}&gateway_return=${outcome}`;
      const payload = {
        data: {
          attributes: {
            line_items: [
              {
                name: `${room.name} · ${room.room_number} · Rent ${rentMonth}`.slice(0, 200),
                amount: cents(room.monthly_rate),
                currency: 'PHP',
                quantity: 1,
              },
            ],
            payment_method_types: ['gcash'],
            success_url: returnUrl('success'),
            cancel_url: returnUrl('cancel'),
            reference_number: id,
            send_email_receipt: true,
            pass_on_fees: false,
            metadata: { rent_attempt: id },
          },
        },
      };
      attempt = (
        await client.query(
          `INSERT INTO payment_gateway_attempts(id,payment_id,owner_id,amount_minor,livemode,request_payload,credential_fingerprint,linked_account_id,parent_account_id,approved_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_TIMESTAMP) RETURNING *`,
          [
            id,
            payment.id,
            room.owner_id,
            cents(room.monthly_rate),
            config.live,
            payload,
            config.fingerprint,
            config.linkedAccountId,
            config.parentAccountId,
          ],
        )
      ).rows[0];
      attempt.payment_status = 'pending';
    }
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    return res
      .status(error.code === '23505' ? 409 : 500)
      .json({ message: 'Could not reserve checkout. Check your records before trying again.' });
  } finally {
    client?.release();
  }
  try {
    if (attempt.session_id) return res.json(publicAttempt(await reconcile(attempt, config)));
    // Exactly one outbound creation call. Unknown timeouts are held for merchant reconciliation,
    // even if the provider's idempotency-key retention window later expires.
    const claimed = await db.query(
      `UPDATE payment_gateway_attempts SET creating_at=CURRENT_TIMESTAMP,creation_started=TRUE WHERE id=$1
      AND session_id IS NULL AND creation_started=FALSE RETURNING id`,
      [attempt.id],
    );
    if (!claimed.rowCount)
      return res
        .status(409)
        .json({
          message:
            'This checkout is awaiting confirmation. Check your payment record or contact the owner before paying again. A second checkout has not been created.',
        });
    const session = await provider.api(
      config,
      '/v2/checkout_sessions',
      attempt.request_payload,
      attempt.id,
    );
    provider.validateSession(session, attempt);
    if (
      !/^cs_[A-Za-z0-9]+$/.test(session?.id || '') ||
      session.attributes?.livemode !== config.live ||
      !provider.safeCheckoutUrl(session.attributes?.checkout_url)
    )
      throw new Error('Invalid checkout response.');
    await db.query(
      `UPDATE payment_gateway_attempts SET session_id=$2,checkout_url=$3,creating_at=NULL WHERE id=$1`,
      [attempt.id, session.id, session.attributes.checkout_url],
    );
    await db.query('UPDATE payments SET provider_session_id=$2 WHERE id=$1', [
      attempt.payment_id,
      session.id,
    ]);
    return res.json(publicAttempt({ ...attempt, checkout_url: session.attributes.checkout_url }));
  } catch {
    await db
      .query('UPDATE payment_gateway_attempts SET creating_at=NULL WHERE id=$1', [attempt.id])
      .catch(() => {});
    // An ambiguous provider timeout MUST NOT free the month for a new checkout/manual payment.
    return res
      .status(502)
      .json({
        message:
          'Checkout could not be confirmed. Retry this same room and month to resume safely. Do not send a second payment.',
      });
  }
});
router.get('/:id', authenticateToken, async (req, res) => {
  if (!uuid(req.params.id)) return res.status(400).json({ message: 'Invalid checkout id.' });
  if (!['tenant', 'owner'].includes(req.user.role))
    return res
      .status(403)
      .json({ message: 'Only the paying tenant or receiving owner can check this checkout.' });
  try {
    const ownerChecking = req.user.role === 'owner';
    const scope = ownerChecking
      ? 'JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE a.id=$1 AND a.owner_id=$2 AND bh.owner_id=$2'
      : 'WHERE a.id=$1 AND b.tenant_id=$2';
    const attempt = (
      await db.query(`${attemptSelect} JOIN bookings b ON b.id=p.booking_id ${scope}`, [
        req.params.id,
        req.user.sub,
      ])
    ).rows[0];
    if (!attempt) return res.status(404).json({ message: 'Checkout not found.' });
    // Owners can reconcile receipt, but only tenants may resume the checkout URL.
    const result = (value) => ({
      ...publicAttempt(value),
      ...(ownerChecking ? { checkoutUrl: null } : {}),
    });
    if (attempt.payment_status !== 'pending') return res.json(result(attempt));
    const config = await resolveAttemptConfig(attempt);
    if (
      !config ||
      config.live !== attempt.livemode ||
      config.fingerprint !== attempt.credential_fingerprint
    )
      return res
        .status(503)
        .json({
          message: 'The owner gateway configuration changed. Contact the owner; do not pay again.',
        });
    res.json(result(attempt.session_id ? await reconcile(attempt, config) : attempt));
  } catch {
    res
      .status(502)
      .json({
        message:
          'Payment confirmation is temporarily unavailable. Your payment has not been assumed successful. Check again shortly.',
      });
  }
});

// Mounted BEFORE express.json in app.js. Historical keys are reconciliation-only.
async function webhook(req, res) {
  let config;
  try {
    config = await resolveLegacyOwnerConfig(req.params.ownerId);
  } catch {
    return res.status(503).json({ message: 'Merchant configuration is temporarily unavailable.' });
  }
  return handleWebhook(req, res, config);
}
async function linkedWebhook(req, res) {
  const platform = provider.platformConfig();
  if (
    !platform ||
    !['live', 'test'].includes(req.params.mode) ||
    (req.params.mode === 'live') !== platform.live
  )
    return res.status(401).json({ message: 'Invalid linked webhook scope.' });
  try {
    const row = await linked.storedLinkedAccount(req.params.ownerId, platform.live);
    return handleWebhook(req, res, linked.configFromRow(row, platform, false));
  } catch {
    return res.status(503).json({ message: 'Linked merchant configuration is unavailable.' });
  }
}
async function handleWebhook(req, res, config) {
  if (!config || !provider.verifySignature(req.body, req.get('Paymongo-Signature'), config))
    return res.status(401).json({ message: 'Invalid webhook signature.' });
  let event, session;
  try {
    const envelope = JSON.parse(req.body.toString('utf8'));
    event = envelope.data?.attributes || envelope.data;
    if (event?.livemode !== config.live)
      return res.status(400).json({ message: 'Payment mode mismatch.' });
    if (
      config.linkedAccountId &&
      [
        'merchant.activated',
        'merchant.declined',
        'capability_request.completed',
        'capability_request.declined',
      ].includes(event.type)
    ) {
      try { await linked.refreshOwner(config.ownerId); }
      catch { return res.status(503).json({ message:'Linked account verification is pending. Retry delivery.' }); }
      return res.json({ received: true });
    }
    if (event.type !== 'checkout_session.payment.paid') return res.json({ received: true });
    session = event.data;
    if (!uuid(session?.attributes?.reference_number))
      return res.status(400).json({ message: 'Invalid checkout reference.' });
  } catch {
    return res.status(400).json({ message: 'Invalid webhook payload.' });
  }
  try {
    const attempt = (
      await db.query(`${attemptSelect} WHERE a.id=$1 AND a.owner_id=$2`, [
        session.attributes.reference_number,
        config.ownerId,
      ])
    ).rows[0];
    if (!attempt) return res.status(404).json({ message: 'Checkout not found for this merchant.' });
    if (
      (attempt.linked_account_id || null) !== (config.linkedAccountId || null) ||
      (attempt.parent_account_id || null) !== (config.parentAccountId || null)
    )
      return res.status(400).json({ message: 'Linked checkout recipient mismatch.' });
    if (
      attempt.livemode !== config.live ||
      (attempt.session_id && attempt.session_id !== session.id)
    )
      return res.status(400).json({ message: 'Checkout mismatch.' });
    const confirmed = await reconcile(attempt, config, session.id);
    if (confirmed.payment_status !== 'paid')
      return res
        .status(503)
        .json({ message: 'Provider confirmation is still pending. Please retry delivery.' });
    res.json({ received: true });
  } catch {
    res.status(503).json({ message: 'Confirmation not completed. Please retry delivery.' });
  }
}
module.exports = { router, webhook, linkedWebhook, reconcile };

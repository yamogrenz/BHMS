# Archived: per-owner GCash checkout

This describes the previous integration. New rent checkout uses [BHMS platform linked accounts](../GCASH-GATEWAY.md). The owner-key setup UI described below has been removed. Existing encrypted owner credentials are retained solely for reconciliation of historical pending payments.

The automatic gateway uses PayMongo Hosted Checkout. Each owner's rent is collected
in **that owner's merchant account**, not in a shared platform account or the manual
GCash receiving number. PayMongo settles funds according to that merchant's account
settings. This is a tenant-authorized payment per rent month, not recurring auto-debit.

## Activation

1. Each owner creates and verifies their own PayMongo merchant account and enables
   GCash as an available payment method.
2. Apply the migration with `npm run db:migrate-payments` and restart the backend.
3. Recommended: owners use **Payments -> Online GCash** to connect their own account.
   The card displays their exact webhook URL. They register/enable that URL in their
   PayMongo dashboard, then enter their secret key and current BHMS password in the
   private owner form. The backend uses a GET request to verify the existing webhook
   and retrieve its signing secret; it does not create a webhook, checkout, or charge.
   Alternatively, the administrator can configure owner-specific
   `PAYMONGO_OWNER_<owner-user-id>_SECRET_KEY` and
   `PAYMONGO_OWNER_<owner-user-id>_WEBHOOK_SECRET` environment settings.
   Never paste keys into chat, frontend source files, payment records, or source control.
4. Set `PUBLIC_APP_URL` to the frontend's origin and `PUBLIC_API_URL` to the backend's
   origin. For local sandbox testing, expose the backend through an HTTPS development
   tunnel so PayMongo can deliver webhooks; use that public HTTPS URL for the webhook.
   In production, reverse-proxy `/api/` on the frontend's HTTPS origin to this backend
   (including the webhook route). The frontend's HTTP interceptor routes API calls
   there rather than attempting to call the tenant's localhost after checkout.
5. In **each owner's** PayMongo dashboard, register an HTTPS webhook:
   `https://your-backend/api/payments/webhooks/paymongo/<owner-user-id>`.
   Subscribe to `checkout_session.payment.paid` and copy that endpoint's signing
   secret to the matching owner's server configuration. Match test/live mode.
6. Start with `sk_test_...`, a test webhook secret, and `PAYMONGO_LIVE_ENABLED=false`.
   Test records are visibly marked TEST and excluded from rent/lease totals and owner
   payment notifications. They do not block a real payment for the same rent month.
7. Only after successful provider sandbox verification and the owner's approval,
   use that owner's `sk_live_...` key and live webhook secret, HTTPS frontend/backend
   origins, and explicitly set `PAYMONGO_LIVE_ENABLED=true`.

Without valid configuration for an owner, online checkout is disabled for that owner's
properties. The existing manual transfer/receipt flow remains available separately.
A personal GCash number does not activate merchant checkout. Never test real charges
with live credentials during development.

## Owner self-service and encrypted storage

The Online GCash card requires explicit merchant ownership confirmation and the
owner’s current password. Only that authenticated owner can save or disconnect their
connection; a submitted owner id is never trusted. A single connected merchant account
serves all rooms under that owner's properties. It does not affect other owners.

The public HTTPS `PUBLIC_API_URL` and `PUBLIC_APP_URL` must be configured by the
administrator first. Submitted secrets are stored in `owner_payment_accounts` using
AES-256-GCM with owner-bound authenticated encryption and are never returned to the
browser. They are cleared from the form after submission, logout or closing the card.

For local development, the first successful connection generates a private 32-byte
encryption key in `.private/payment-credentials.key`, outside served/static folders.
Back up this file securely and restrict filesystem access to the backend account
(including Windows file ACLs). `.private/` and `.env` are excluded from source control.

Production requires a dedicated `PAYMENT_CREDENTIAL_ENCRYPTION_KEY`: canonical
base64 encoding of a cryptographically random 32-byte key, stored in the server's
secret manager. Local-file fallback is disabled in production. If migrating existing
encrypted connections from development, supply the same encryption key securely;
do not generate a different key without re-connecting the accounts. Losing or replacing
the encryption key makes stored connections unavailable rather than falling back to
another merchant. This key is separate from JWT and PayMongo keys.

Changing merchant credentials is blocked while pending checkouts use a different API
key. Re-verifying the same API key may refresh its webhook signing secret safely.
Disconnecting is blocked while any checkout remains pending and preserves payment
history. A disabled connection suppresses old environment settings so disconnect never
silently re-enables a different account. It does not close the merchant account or
disable the webhook in PayMongo; manage those explicitly in the PayMongo dashboard.
Live keys still require the administrator's explicit live flag and HTTPS origins.

## Tenant flow

Payments -> Pay room fee -> choose the lease and rent month -> Pay online with GCash.
The amount comes from the active lease, not from the browser. Checkout accepts GCash
only and does not add a tenant surcharge (`pass_on_fees=false`); provider fees are
deducted according to the owner's merchant agreement.

## Upcoming rent reminders and monthly tenant approval

Tenants receive in-app reminders in their dashboard notification bell and under
Payments -> Upcoming room fees. Reminders begin seven days before the monthly due
date, use Asia/Manila calendar dates, and refresh while the dashboard is visible.
The default due day is the lease start day; months with fewer days use their final
day. No new full-month fee is scheduled on or after the move-out date. This is a
calendar-based reminder, not a newly issued invoice or a late-fee calculation.

Reminders exclude verified real payments assigned to that billing month. Sandbox
transactions do not settle rent. Pending submissions show their existing payment
record rather than prompting another transfer. Partial dated payments direct the
tenant to the owner to confirm the remaining balance, because checkout currently
charges the full monthly fee. Older rent records without a billing month are flagged
for review rather than guessed from their submission date.

Clicking a reminder preselects the correct booking and billing month but never
creates a checkout. The tenant reviews their payment history, checks the one-month
approval box, and clicks Approve & continue to GCash. The server requires explicit
approval and records `payment_gateway_attempts.approved_at`. The tenant then completes
GCash authorization on the provider screen. Future months require fresh approval;
there is no off-session mandate, auto-debit, tokenized recurring wallet, or background
charging scheduler. Success is still verified by the provider, never from a redirect.

The notification bell deduplicates repeated refreshes within a session and issues
a nearer reminder at seven-to-four days, three-to-two days, tomorrow, and due today.
Paid or submitted months remove obsolete pay-now alerts. These are in-app messages
while the tenant uses the dashboard, not email, SMS, or operating-system push alerts.

After checkout, a signed webhook automatically reconciles the payment using the
owner's authenticated PayMongo API. The tenant's return page also checks provider
status. A success URL is never proof of payment. Pending records provide a **Check
GCash confirmation** action; submitting the same room/month resumes an existing
session rather than creating a new charge. Canceling the browser checkout does not
cancel the provider session or mark rent paid.

## Owner payment confirmation

Owners open Payments and choose **Confirm payment** on a pending manual GCash
submission. Review the tenant, room, billing month, amount, reference and receipt,
then choose **Confirm received payment**. Check the actual receiving account's
transaction history, tick the receipt acknowledgment, and confirm. An optional
review note is saved with the reviewed and paid timestamps. The server restricts
reviews to the property's owner (or an administrator) and only accepts a pending
submission once. Declining requires a reason visible to the tenant. The dashboard
refreshes payment history, totals, lease payment details and upcoming reminders.

For online PayMongo checkout, choose **Check GCash**, then **Check GCash
confirmation** in the details. The server verifies the checkout using the original
receiving owner's credentials; only a provider-verified successful payment becomes
paid. Pending or unavailable provider results stay unconfirmed. This check does
not create another checkout or charge, and owners are not given the tenant's
checkout URL. Both original merchant ownership and current property ownership are
required. Gateway payments still cannot be manually marked paid or declined.

## Safety and operations

- Merchant credentials are entered only in the authenticated owner's private setup
  form and sent over HTTPS (local loopback is allowed for development). They never
  appear in tenant responses or source code. No GCash PIN/OTP is collected by this app.
- Webhooks use raw bytes, timestamped HMAC-SHA256 signatures, constant-time comparison,
  merchant/mode/session/reference/currency/amount checks and provider-side retrieval.
- Duplicate webhooks cannot credit rent twice. Gateway records cannot be manually
  marked paid or deleted. Related booking/room deletion is also blocked by an audit FK.
- A failed payment *attempt* within a still-active checkout is not treated as a terminal
  failure, because the tenant can retry that checkout. Only a provider-confirmed expired
  session releases the rent month. Reconciliation occurs on webhook delivery, checkout
  return, or the tenant's status check, not through a background scheduler.
- After an uncertain create-session timeout, the reservation stays pending and **no
  second outbound create request is made**. The merchant/administrator must find the
  checkout by its UUID reference in PayMongo and reconcile it before any new payment.
  A paid webhook can recover a session whose create response was lost. Do not delete
  reservations to “retry.” This also covers process crashes and expired idempotency keys.
- Changing an owner's API key while an attempt is outstanding deliberately blocks
  resumption until an administrator reconciles old attempts. A key fingerprint is
  stored, not the key. Do not reassign owner ids or keys to another merchant.
- Manage refunds in PayMongo's merchant dashboard. Automatic refund/chargeback sync,
  and recurring auto-debit are not included.

## Verification

Local tests mock provider responses and create no real charge. Before production,
each owner must validate successful, canceled, declined, delayed and repeated sandbox
payments against PayMongo and verify webhook delivery from the public HTTPS endpoint.

Official references:
- [Hosted checkout](https://docs.paymongo.com/docs/payment-channels-hosted-checkout)
- [Webhook signing](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management)
- [Provider security](https://docs.paymongo.com/docs/developer-tools-best-practices-1)

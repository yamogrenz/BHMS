# BHMS platform payments with linked owners

BHMS uses the platform secret key and PayMongo's `Account-ID` header to create checkout on the authorized owner's linked merchant account. Funds settle to that owner's wallet. This implementation does not route funds to the platform wallet, deduct a commission, or enable recurring debit. Owners complete PayMongo verification and never submit API keys to BHMS.

## Configure the platform

1. Activate the BHMS PayMongo account and enable linked accounts. Confirm your platform can read account status/capabilities and create/retrieve checkout and child webhooks under the relationship's delegated permissions.
2. For an installation that already has the payment tables, run `npm run db:migrate-platform-payments`. New setup and `npm run db:migrate-payments` include this additive migration. It preserves historical payment recipients and statuses.
3. Configure the server using [this example](examples/platform-payments.env.example): `PAYMONGO_PLATFORM_SECRET_KEY`, `PAYMONGO_PLATFORM_ACCOUNT_ID`, `PUBLIC_APP_URL`, and `PUBLIC_API_URL`. Public URLs must be origins without paths or queries and must use HTTPS in live mode.
4. Register the parent webhook at `PUBLIC_API_URL/api/payments/webhooks/paymongo/platform` for `linking_request.accepted`, `linking_request.declined`, and `linking_request.cancelled`. Configure its signing secret as `PAYMONGO_PLATFORM_WEBHOOK_SECRET`.
5. Configure persistent encryption storage. Production requires `PAYMENT_CREDENTIAL_ENCRYPTION_KEY`, canonical base64 encoding of 32 random bytes. Preserve the existing encryption key when migrating encrypted accounts. Development retains `.private/payment-credentials.key`. The key protects child webhook signing secrets and historical owner credentials.
6. Test authorized sandbox linked accounts before setting `PAYMONGO_LIVE_ENABLED=true`. PayMongo invitations are live-only and test-key invitations are not persisted. BHMS blocks sandbox invitation creation rather than returning a fake signup link. Onboarding itself creates no rent charge.

The code cannot activate the platform for you, approve KYC/KYB, or bypass GCash eligibility. No real invitation, checkout, or email is created by local tests or migrations.

## Invite and verify owners

Administrators open **Payments → Linked owner payments**, select an active owner, enter their current BHMS password and confirm creating an invitation. BHMS uses the owner's registered email, not a browser-supplied email or recipient ID.

Share the generated PayMongo signup link with the owner through your usual channel. PayMongo does not automatically email these invitations, and this workflow does not send email. Owners can also retrieve or request their invitation through **Payments → Online GCash**.

The owner opens the invitation, completes PayMongo onboarding using the invited email, and requests GCash activation in PayMongo if needed. **Check connection** then verifies the relationship, merchant activation, GCash capability and child webhook. Accepted invitation alone never enables checkout. Verification errors disable cached readiness.

Interrupted invitation creation is held rather than retried automatically. The administrator finds the existing `lr_…` invitation in PayMongo, enters it in the recovery field and chooses **Check connection**. BHMS checks its registered email and parent account before binding it. Bound invitations and recipients cannot be replaced through the form.

For existing PayMongo accounts, use PayMongo's supported existing-account linking process. The current BHMS form uses matching-email invitations; it does not accept an arbitrary merchant ID. Confirm the supported flow with PayMongo if an existing-account email invitation is rejected.

Owners can disable online payments after pending payments are reconciled. This preserves history and the linked account. Re-enabling verifies the same account instead of creating another invitation.

## Payment isolation and webhooks

BHMS lists or registers the child's webhook using the platform key and child `Account-ID`:

`PUBLIC_API_URL/api/payments/webhooks/paymongo/linked/<owner-id>/<live-or-test>`

Events include `checkout_session.payment.paid`, merchant activation/decline and capability completion/decline. Child payment events are delivered to this endpoint, not the parent's invitation endpoint. Signing secrets are encrypted and bound to the owner, parent, child and mode.

Each attempt stores its parent ID, linked recipient ID, mode, key fingerprint, approved billing month and server-calculated amount. Creation and reconciliation keep that exact recipient. Provider-added `PYM_executed_for` / `PYM_requested_by` metadata are verified alongside the amount, currency, session/reference and GCash source. Browser redirects cannot mark rent paid.

Duplicate callbacks cannot credit rent twice. Uncertain checkout creation remains held and is never automatically recreated. Reconcile an uncertain outcome before starting another payment. Manual receipt payments remain separate.

## Historical payments

Attempts without a linked recipient retain their original per-owner configuration and old `/api/payments/webhooks/paymongo/<owner-id>` endpoint for reconciliation only. Keep the old keys, webhooks and encryption key until those pending payments are resolved. New checkout never falls back to owner credentials or the platform wallet. Do not rewrite historical recipients or statuses. [Archived integration](legacy/GCASH-GATEWAY.md).

## Verification

- `npm test`: mocked backend authorization, onboarding, capabilities, webhook and recipient isolation checks.
- `npm run test:tooling`: imports and source organization.
- `npm run test:browser -- --payment-editors-only`: built frontend with mock APIs.
- From `app-ui`, run component tests and `npm run build`.

Local mocks do not prove live account permissions, settlement or webhook reachability. Confirm these against PayMongo before production. Account/linking API resources use `https://accounts-api.paymongo.com`; payment resources use `https://api.paymongo.com`.

References: [linked accounts](https://docs.paymongo.com/docs/account-settings-linked-accounts), [linked transactions](https://docs.paymongo.com/docs/account-settings-linked-transactions), [account capabilities](https://docs.paymongo.com/docs/account-settings-account-capabilities), [hosted checkout](https://docs.paymongo.com/docs/payment-channels-hosted-checkout).

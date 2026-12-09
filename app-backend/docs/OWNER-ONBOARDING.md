# Owner registration and verification

Owners create an account first, then sign in to `/owner-onboarding` to verify their email and submit identity documents. After account approval, owners can submit a property with its details and listing photos. An administrator must approve the property before the owner can add rooms.

## Flow

1. Create account: name, email, Philippine mobile number and a unique password of 15–128 Unicode characters. The shared [password policy](PASSWORD-POLICY.md) applies to both owner and tenant accounts.
2. Request a registration email code. It expires in 10 minutes, is single-use and permits five attempts. Resending requires a persisted 60-second cooldown. Registration OTP records are separate from password-reset records and are hashed with the server secret.
3. Upload a clear government-issued ID. Authorized managers additionally upload authorization from the property owner. Document previews, replacements, removal and draft saving are supported. Confirm accuracy and consent before submitting.
4. Track application status: Draft, Under review, Changes requested, Approved or Not approved. Changes-requested applications can be corrected and resubmitted. Final rejection is read-only; contact Support to discuss it.
5. Approved owners continue to property setup. Each property requires administrator approval before room creation.

Profile photos are optional and can be skipped. Pending and rejected owners can sign in to see their application and use Support. Rental-management APIs are blocked by database-backed session middleware, including with a previously issued token. Suspended accounts and revoked tokens remain blocked entirely.

## Admin review

Open the owner in Users. New applications show email status, applicant type, private document previews and review history. Choose Approve, Request changes or Reject. Changes and rejections require a clear reason of 10–1,500 characters. Decisions check the application version under a row lock. New applications cannot bypass this through bulk approval or generic profile updates.

Existing accounts retain their current verification status; approved legacy owners are not forced through onboarding again. Legacy pending applications keep their existing admin review controls. New registration cannot use the old owner `/api/auth/signup` path.

Tenant and owner signup use the same neutral conflict message without naming an existing account or its status. This is a wording safeguard, not complete account-enumeration protection: successful signup still returns a session, while a conflicting registration returns 409. A verification-first signup flow would be needed to make public responses indistinguishable.

## Private documents

Normalized WebP bytes are stored in `owner_application_documents`, not in public uploads. The dedicated document endpoint requires a current active session and restricts access to the applicant or an administrator. Responses use `Cache-Control: no-store`. List APIs return metadata/counts only. Replacement overwrites the private bytes; historical events retain decisions and reasons, not copies of old IDs. Database backups should be protected according to the deployment's retention/access policy.

## Notifications and email

Application submissions/resubmissions create persistent admin notifications. Decisions appear on the owner's application page, create an account notification and queue an email in `owner_onboarding_mail`. The server starts a mail worker after listening; it retries failed delivery every 15 minutes, up to 10 attempts, using stable provider idempotency keys. The review transaction remains successful even when email delivery fails.

Uses existing `RESEND_API_KEY`, `INVITATION_EMAIL_FROM` and `APP_PUBLIC_URL`. Set `APP_PUBLIC_URL=http://localhost:4200` for local use, and a trusted HTTPS frontend origin in production. Resend must accept the configured sender/recipient. No email key or OTP is returned by APIs or logged. Tests mock delivery and never send email to real recipients.

## Setup and validation

Run `npm run db:migrate-owner-onboarding` for an existing database, or use the standard dated migration runner. Fresh database setup includes the migration automatically. Restart the backend after updating server code.

Backend coverage: `node --test tests/integration/owner-onboarding.integration.test.js`. Frontend tests cover short registration, OTP, conditional authorization, draft preservation, submission and review-state locking. Run `node tests/browser/owner-onboarding.cjs` after building the frontend for desktop, tablet and mobile checks using isolated mocked APIs, without creating real accounts.

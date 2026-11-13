# Security hardening — November 9, 2026

This change addresses the authentication, session, throttling, configuration and backup weaknesses found in the source review. It does not certify that the application is free of vulnerabilities.

## Changes in this release

| Area | Enforced behavior |
| --- | --- |
| Sign-in | Generic credential errors, dummy password verification for missing accounts, database-backed IP/account throttles and Argon2id upgrades for legacy bcrypt hashes |
| Registration | Generic HTTP 202 responses; email OTP verification before account creation; no access token until email ownership is proved; owner approval remains separate |
| Password changes | The user must enter their current password. Administrators cannot set another user's password. A change or reset invalidates all existing sessions. |
| Password recovery | Queued email delivery with uniform public responses; six-digit OTP, 10-minute expiry, five attempts; a separate single-use reset grant; resetting a password preserves MFA |
| Browser storage | Access tokens and account data live in memory. Legacy localStorage credentials are removed. Reload restores the session through an opaque HttpOnly cookie. |
| Sessions | Access tokens last 15 minutes and renew silently through the HttpOnly cookie. Tenant/owner sessions expire after 30 minutes without interaction or 8 hours total; administrators after 15 minutes without interaction or 4 hours total. API polling, page reload and token renewal do not extend inactivity. Logout revokes the server session. Account security lists devices and supports individual/all-device sign-out. |
| MFA | Authenticator enrollment is mandatory for administrators at sign-in and available to tenants/owners under Account security. TOTP codes prevent replay; ten one-time recovery codes are shown at enrollment. Secrets are encrypted and recovery codes hashed. Enabling MFA revokes prior sessions. |
| Request protection | Cookie endpoints require an allowed Origin and custom request header. Production cookies use Secure, HttpOnly and SameSite=Lax. Anonymous JSON is limited to 16 KB; large photo JSON requires a valid session. |
| Abuse controls | Login, signup, reset, MFA, session bootstrap, owner-email verification and invitation claim/preview counters persist in PostgreSQL across restarts and API instances. Verification codes also have persisted attempt limits. |
| Database | Local runtime uses a dedicated non-superuser role with table DML and sequence access. Database setup/migrations use separate credentials. Remote production connections require verified TLS. |
| Operations | Production startup rejects unsafe credentials/origins/configuration. API security headers include CSP and HSTS. New backups encrypt the database, uploaded files and manifest with AES-256-GCM. Authentication events contain hashed account/IP identifiers, not credentials. |

The access-token lifetime is fixed by the server; the old JWT_EXPIRES_IN setting does not override it. Dashboard polling does not extend the inactivity deadline. API unavailability fails authentication closed.

## Sign-in and recovery

Existing access tokens become invalid after this release. Sign in again. Administrators enter their password, copy the setup key into an authenticator app, verify its code, and store the recovery codes privately. Subsequent sign-ins require the authenticator or an unused recovery code.

Tenants and owners can open their account menu → **Account security** to change their password, enroll an authenticator, inspect signed-in devices, or revoke sessions. An unsuccessful server logout leaves the current browser session visible so the user can retry.

Account security initially shows action buttons. Choosing Change password reveals the current and new password fields; choosing Set up authenticator reveals only the current password. Both operations verify the current password on the server. An incorrect password returns `403 CURRENT_PASSWORD_INVALID`, allowing an inline retry without treating it as an expired session. Authenticator keys appear only after successful password verification. Cancelling clears the editor's passwords and pending setup key; completing enrollment still requires the authenticator code and displays recovery codes once.

Dashboard password changes additionally require a six-digit code sent to the account's registered email. The signed-in session and requested password hash are bound to the challenge. Codes expire after five minutes, work once, and permit five guesses in total; resending has a persistent 60-second cooldown, invalidates the older code, and does not reset attempts. The pending hash and mail payload are encrypted; raw passwords and codes are not logged or returned in API responses. The password is unchanged until confirmation commits, at which point all sessions and pending reset grants are revoked, MFA remains enabled, and an email notice is queued.

Use `/api/auth/password-change/request`, `/resend`, `/confirm`, and `/cancel` from the authenticated account-security flow. Direct password updates through `/api/users/:id` return `PASSWORD_CHANGE_OTP_REQUIRED`; profile editing cannot bypass email verification. Closing or cancelling the pending OTP form invalidates its challenge. Delivery uses the existing authentication email worker, which skips expired, cancelled and superseded code jobs. No database migration is required; restart all API instances together to activate the new endpoints and mail handler. Email configuration must be available before requesting a code. Tests use isolated records and a mocked email provider.

### Session experience

The browser renews an access token one minute before its 15-minute expiry; concurrent requests share one renewal. A rejected expired token can be renewed and retried once. Network failures do not replay writes or immediately sign out an otherwise valid session.

Only explicit user interaction reports to `POST /api/auth/activity` extend the inactivity deadline. The client batches trusted pointer, keyboard, touch and wheel activity to at most one report per 30 seconds. `POST /api/auth/session` is read-only with respect to inactivity. Both cookie endpoints require a trusted Origin and the custom session header and have their own rate limits. These reports are an inactivity UX mechanism, not proof of a human; server-side absolute limits and revocation remain authoritative.

Two minutes before inactivity expiry, a keyboard-accessible warning offers **Stay signed in** and **Sign out**. At the absolute limit, renewal cannot extend the session and the warning instead requests another sign-in. A sleeping tab checks the server on resume; another active tab can extend the shared session, but an expired session cannot be revived. Sign-out is also communicated to other tabs on the same origin.

Expiry clears memory credentials, attempts server revocation, and redirects to login. Expired cookie exchanges revoke the stored session and clear the HttpOnly cookie; all authenticated APIs independently reject expired sessions even when a browser is offline. A failed network request cannot guarantee remote revocation until the server is reachable. Explicit sign-out failures remain visible for retry.

The previous dashboard/browse/onboarding route is retained in sessionStorage and checked against local allowed routes before returning after sign-in. Tokens, passwords, private documents and form contents are not stored there. Silent renewal leaves open forms in memory; session expiry deliberately does not persist sensitive drafts. Save drafts through the existing authenticated draft feature before signing out. Current-password verification for password changes and authenticator setup, and required administrator MFA at login, continue to apply.

MFA cannot be disabled by password reset or by an ordinary support action. If an administrator loses both their authenticator and every recovery code, use a documented, identity-verified operator recovery procedure; do not add a public bypass. First enrollment depends on the account password, so enroll existing administrators promptly and rotate any compromised administrator password first.

## Required configuration

Use [the example](examples/security.env.example) as a list of settings, not as working credentials. Secrets must remain outside Git, frontend bundles and screenshots.

- JWT_SECRET: at least 32 random bytes encoded as hex; changing it signs everyone out.
- AUTH_DATA_KEY: independent 32-byte random hex key for MFA and pending authentication mail/registration data. Preserve it across deployments and restores. Replacing it makes existing encrypted data unreadable.
- BACKUP_ENCRYPTION_KEY: another independent 32-byte random hex key. Store a protected recovery copy separately from backups. Without it, encrypted backups cannot be restored.
- DB_USER/DB_PASSWORD: restricted runtime account. MIGRATION_DB_USER/MIGRATION_DB_PASSWORD: elevated provisioning account, supplied to migration jobs only in production. Never start the production API with KALIRENT_DATABASE_ADMIN=1.
- NODE_ENV=production; APP_PUBLIC_URL and CORS_ORIGINS must be exact HTTPS origins. Use verified database TLS and a trusted CA for a remote database.
- RESEND_API_KEY and INVITATION_EMAIL_FROM: a valid key and sender on a verified domain. General signup/recovery delivery requires these. A provider sandbox sender can restrict recipients.

The local hardening helper has already provisioned a restricted runtime role and rotated the local JWT secret. It is deliberately limited to a local database. Do not routinely rerun it: it rotates credentials and ends sessions. Windows file permissions must restrict the local .env and migration credentials to the application operator; Unix file modes alone do not configure Windows ACLs.

Rotate any email/payment provider API keys or database administrator credentials previously exposed in screenshots or logs through their provider/admin tools. Generating a new local JWT key does not revoke those external credentials.

## Deployment

1. Keep a known-good backup and its encryption key. Test the release against a separate database first.
2. Run npm ci in both applications. Apply migrations using the migration role. The new migration is database/migrations/20261109-auth-security.sql; deploy it before restarting the API.
3. Build and deploy the frontend and API together. Do not mix the previous localStorage client with the new cookie/session API.
   Production builds disable critical-CSS inlining because Angular's generated inline stylesheet-loader handler is blocked by the strict script policy. Styles load through a normal external stylesheet without relaxing the policy.
4. Serve the frontend over HTTPS and proxy /api and /uploads to the API on the same origin. All /uploads requests must reach the application's file-access checks; never alias the uploads directory directly in the web server.
5. Configure TLS, CSP, HSTS and forwarding at the actual host. [The Nginx example](examples/nginx-security.conf) shows a same-origin deployment; replace its domain, certificate and static-root paths. API forwarding headers are trusted only from loopback proxies. Restrict direct API access with host/network controls. Do not enable a blanket trust-proxy setting for an arbitrary remote proxy.
6. Verify signup mail, OTP expiry, administrator MFA, device logout and authorized private-photo access. Check readiness and logs before enabling traffic.

The local database already has the security migration. The general migration runner initially detected a pre-existing checksum mismatch in `20261108-z-property-listing-photos.sql`. This was resolved on November 12, 2026 by restoring its original LF line endings, which exactly reproduced the stored checksum. Existing ledger entries were preserved and the full runner now passes. See [repair details](MIGRATION-LINE-ENDINGS.md).

## Replacing an existing administrator's credentials

Use `npm run db:update-admin` to replace credentials while preserving the administrator's ID, linked records, role, active state and authenticator settings. This differs from `db:seed-admin`, which identifies accounts by email and can create a second administrator when its email changes.

Set these values locally in `.env` before running the update:

```dotenv
ADMIN_ID=3
ADMIN_EMAIL=your-new-address@example.com
ADMIN_PASSWORD="replace with your own unique passphrase"
```

Replace the example ID with the intended administrator's actual ID. Alternatively, use `ADMIN_CURRENT_EMAIL` instead of `ADMIN_ID`; do not set both. The command only updates an existing administrator, refuses an email used by any other account, and validates/hashes the new password. It changes credentials and revokes sessions in one transaction. It does not delete or merge accounts, promote another user, disable MFA, or mark a replacement email verified. Remove the password from `.env` after a successful update. Never send passwords through chat or command-line arguments.

## Backups and monitoring

New backup folders contain database.dump.enc, encrypted uploaded files and an encrypted manifest. Backups fail before writing if the encryption key is absent. Verification checks authenticated encryption, context, sizes and hashes before restore. Restore still requires a separate pre-created database and empty upload target.

The restore tool can verify historical v1 archives; restoring their unencrypted content requires the explicit --allow-legacy-unencrypted flag. Old archives are not retroactively encrypted. Restrict their access and migrate them to encrypted storage under your retention policy. Pause writes or coordinate storage snapshots for database/upload consistency. Restore uses the configured database credentials; use a separate restore role/job when the runtime role lacks privileges in the restore target.

auth_events records login failures/success, logout, session revocation, MFA and password events. The worker retains authentication events for 90 days and expired sessions for 30 days, and removes expired authentication codes/outbox jobs. Monitor repeated failures, delivery failures and unexpected session creation. Configure host alerts and encrypted off-machine backups; source code cannot activate your hosting provider's monitoring or backup schedule.

Do not log authorization/cookie headers, passwords, OTPs, authenticator setup keys, recovery codes or uploaded identity/receipt contents.

## Verification coverage

Tests cover session revocation/idle expiry, missing/invalid origins, legacy-token rejection, password reauthentication, administrator MFA/replay/recovery, registration enumeration resistance, reset OTPs, persistent concurrent rate counters, bounded anonymous bodies and encrypted-backup tampering. Frontend tests cover verification gating, memory-only session restoration and logout failures. Dependency audits are recorded under ignored artifacts/ and are time-specific snapshots.

Local verification on November 9, 2026:

- 669 backend unit tests, 180 PostgreSQL integration tests, 992 frontend tests and 8 tooling checks passed.
- The production build passed; existing component CSS budget warnings remain.
- 14 mocked browser checks passed at desktop and mobile sizes, including private documents, notifications, payment dialogs and recovery.
- Runtime database checks confirmed the restricted application role and readiness response. Cookie endpoints rejected requests without a permitted browser origin.
- An encrypted database/uploads backup was created and verified, including 71 uploaded files. Verification does not replace an isolated restore drill.
- Both production dependency audits reported zero known vulnerabilities at the time of testing.

References: [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [MFA guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).

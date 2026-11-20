# Login and account security

Password sign-in remains available to tenants, owners and administrators. A verified
account normally signs in with its password; signup verification is not repeated.
Existing authenticator users still enter a current code or a one-use recovery code.
Administrators must enroll an authenticator before receiving a session.

## Easier sign-in

- The login screen keeps the entered email, supports password managers and password
  visibility, and shows progress while a request is pending.
- A rate-limited request shows a countdown using the server's retry interval.
- Connection errors offer a retry without exposing server administration instructions.
- The existing browser-session initializer restores a valid HttpOnly-cookie session.
  Access tokens stay in memory. Restoration and polling do not extend inactivity.
- Account security contains Change password, Authenticator and Signed-in devices.
- Owners and tenants can choose **Authenticator → Turn off authenticator**. This
  requires their current password and a current authenticator code or unused
  recovery code. Admin authenticator verification remains mandatory.

## Attack protection

Existing persistent limits remain: 60 password sign-in requests per IP and 10 per
email/IP pair in 15 minutes. These count requests, not just wrong passwords.
Successful completed sign-in resets the email/IP counter.

Six failed password attempts for one normalized email within 15 minutes trigger an
additional check even if the attempts come from different IPs. After a correct
password, users without an authenticator must enter an emailed code. Accounts with
an authenticator use their existing second factor. This signal does not globally
lock the account; other accounts remain unaffected. Email is queued only after the
password has been verified. Security-code mail is limited to five requests per
account in 15 minutes.

Email and sensitive-action challenges expire after five minutes, allow five code
attempts, and work once. Failed attempts persist even when verification rolls back.
Identity grants are bound to the active session, account version, exact browser
origin and intended action; they expire after five minutes and are consumed in the
same database transaction as the protected change. Receiving-account changes and
authenticator enrollment/removal use this flow. Turning off the authenticator clears
its secret and recovery codes, invalidates outstanding challenges and prior sessions,
then issues a fresh session on the current device. A security email is queued in the
same transaction. Password changes
retain the existing current-password plus email-OTP confirmation flow.

Challenges cannot issue a session for an inactive account or bypass a revoked
security-settings session.

Argon2id hashing, legacy-password hash upgrades, generic invalid-login responses,
password breach checks on password creation/change, audit events, and secure
production cookies remain in place. No permanent attacker-triggered account lockout
or third-party CAPTCHA service has been added.

Session limits remain unchanged:

| Account | Inactivity limit | Absolute limit |
| --- | --- | --- |
| Tenant / owner | 30 minutes | 8 hours |
| Administrator | 15 minutes | 4 hours |

## Deployment

1. Use Node.js 22 or newer; CI currently uses Node.js 24. Run `npm ci`.
2. Apply `npm run db:migrate` before restarting the API. The previously applied
   `20261120-login-passkeys.sql` migration remains unchanged because it also creates
   shared identity-proof storage and binds authenticator challenges to their
   initiating origin/session. The passkey routes, UI and dependency have been
   removed; its historical table is unused. Do not edit applied migration history.
   Give the runtime role CRUD access to `auth_proofs` using the normal restricted
   database-role provisioning.
3. Set `APP_PUBLIC_URL` and allowed CORS origins to the final HTTPS website origin.
   Serve the API under the website's `/api` reverse proxy as already configured.
4. Keep `JWT_SECRET` and `AUTH_DATA_KEY` stable and private; queued verification mail
   uses the configured email service and the existing outbox worker. Check actual
   email delivery and authenticator enrollment/recovery on staging before launch.

Password sign-in and authenticator recovery-code paths remain available.

## Verification

- `npm test`: backend unit suite.
- `npm run test:integration`: full suite in a disposable database, including
  action/session/origin binding, expiry, code attempts, disabled passkey endpoints,
  password recovery and mandatory administrator MFA.
- `node tests/browser/login-security.cjs`: built Angular app against the real API
  and a disposable database; password login, security menu, email identity
  verification, authenticator setup and mobile dialog layout. It does not send
  real email or alter application accounts.

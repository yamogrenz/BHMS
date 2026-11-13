# Password recovery with email codes

Open **Forgot password** on the sign-in page. Enter the account email, enter the six-digit code received by email, then choose and confirm a new password. This works for tenant, owner and admin accounts.

- Codes expire after 10 minutes and are locked after five incorrect attempts.
- Resend becomes available after 60 seconds in the form. Each new request invalidates earlier codes and verified reset sessions. Requests are also rate limited by the server.
- Verification consumes the code and returns a separate, single-use reset grant valid for 10 minutes. Password fields appear only after verification; the API also requires verification.
- Passwords use the shared [15–128 character policy](PASSWORD-POLICY.md), support Unicode passphrases, and are checked against known breaches before saving an Argon2id hash. Successful changes invalidate existing sign-in sessions.
- Unknown, inactive, and undeliverable addresses receive the same request response to avoid exposing registered accounts. Codes and reset grants are stored only as hashes. The frontend keeps the challenge/grant in memory, never in local storage or a URL.
- Legacy reset links do not bypass verification. Start a new email-code request instead.

Run `npm run db:migrate` after updating the backend, then restart it. The additive `20261031-password-reset-otp.sql` migration adds the code hash, attempt count and verification timestamp to `password_resets`.

Email delivery uses the existing `RESEND_API_KEY`, `INVITATION_EMAIL_FROM` and valid `APP_PUBLIC_URL` configuration. The sender must be authorized by Resend; a testing sender may be restricted to the account's own address. Check provider delivery logs if a code does not arrive. Do not expose credentials or codes in application logs.

Automated route/integration tests mock email delivery; integration tests use temporary PostgreSQL tables. Browser checks use mock requests and never reset a real account.

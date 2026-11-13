# Password policy

All new tenant/owner passwords, invitation claims, resets and profile password updates require 15–128 Unicode code points after NFC normalization. Spaces and Unicode are allowed; there are no required character mixtures or scheduled expiry. Passwords are never trimmed. Common passwords, repeated single characters, exact name/email matches and known breached passwords are rejected.

The frontend gives local strength estimates, supports paste/autofill and has show/hide controls. Its strength meter is guidance, not a separate complexity requirement. The backend always validates the final password.

## Breached-password checks

On submission the backend checks the free Have I Been Pwned Passwords HTTPS range API. Only the first five hexadecimal characters of the normalized password's SHA-1 hash leave the server; neither the password nor full hash is sent. Response padding is enabled. There are no checks while typing. Public hash ranges are cached in memory for an hour (100 ranges maximum). SHA-1 is used only for this lookup, never credential storage.

The API needs outbound HTTPS access to `api.pwnedpasswords.com`; no API key is needed. A failed, timed out or malformed response returns 503 with a retry message and saves no password. Existing login remains available during an outage. Tests mock the range API and never send real passwords or emails.

## Signup request limits

Tenant and owner signup share a per-connection limit of 10 completed registrations per hour and 60 total attempts per 15 minutes. Validation failures, duplicate-email responses and service failures do not consume completed-registration slots. In-flight registrations reserve a slot until completed; failed or aborted requests release it once. The attempt limit still covers failed requests to bound password-check work.

Blocked signup returns `429`, a `Retry-After` header, `retryAfter` seconds in JSON and a message stating the wait in minutes. Limits are held in the API process memory. Restarting a frontend terminal does not clear them; another backend still listening on port 5000 continues to serve its existing state.

## Storage and existing accounts

New hashes use Argon2id (19 MiB, two passes, parallelism one) with random salts. Existing bcrypt hashes remain valid, including passwords shorter than the new minimum. After successful login, an atomic update upgrades the hash without changing session version. A concurrent password change prevents an outdated login from overwriting the new hash. Existing bcrypt passwords over 72 bytes are rejected rather than silently truncated. NFC normalization applies to new Argon2id passwords, while bcrypt verification first uses the original input exactly.

No database migration or forced reset is needed: the existing `password_hash` column supports both hash formats. The admin seed command now requires `ADMIN_PASSWORD` and applies the same policy; it does not reset a real account unless explicitly run.

References: [NIST password guidance](https://pages.nist.gov/800-63-4/sp800-63b.html), [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [HIBP range API](https://haveibeenpwned.com/API/v3#PwnedPasswords).

# System improvements

The October 30, 2026 release preserves existing records and historical migrations.

The November 9 authentication/session and encrypted-backup changes are documented in [Security hardening](SECURITY-HARDENING.md). Use that document for current sign-in, secrets and deployment requirements.

## Implemented behavior

- Public listing endpoints use explicit public fields. Database checks return no users. Permit/identity downloads require the owner or administrator; room photos remain browsable.
- Uploads have file/count/size limits and actual image decoding. Multipart JPG/PNG/WebP photos are resized, stripped of metadata and stored as WebP. Inline form photos are decoded and validated, while existing inline data is preserved. Failed database writes clean up newly written files.
- Authenticated API/download requests check the current account role, active state and session version. Password/account/role/verification changes revoke older sessions. Login/signup have bounded throttles.
- Admin account deletion ignores conversations that the selected user removed from their inbox only when those conversations contain no messages. Confirmed account deletion locks and rechecks the threads, removes those empty threads, and cascades personal waitlist/inbox/session rows. Preview checks do not delete anything. Actual message history and business dependencies still block account removal.
- Password recovery emails a six-digit OTP, valid for 10 minutes and up to five attempts. Verification consumes the code and issues a separate single-use grant (valid for 10 minutes) before a password can change. Resending invalidates earlier codes/grants; changing the password ends existing sessions. Only hashes are stored, and request responses do not disclose whether an account exists.
- Payment history records real actors. Approved records cannot be reopened through the generic update route. Hard deletion is blocked by the API and database. Refund recording needs a reason and confirmation of an external refund; it does not transfer funds. Paid records have a printable acknowledgment, explicitly labeled as an acknowledgment rather than a tax invoice.
- Notification history and read state persist per recipient in PostgreSQL. Recipient filtering excludes self-generated cancellation/creation notices. Initial history establishes a baseline; existing pending incoming owner requests remain visible.
- Dashboard polling reads account-scoped revision counters before fetching changed datasets. Hidden tabs skip polling. User directory responses omit verification blobs, use bounded API pages and display 50 records per page. Documents load when an administrator opens an owner account.
- Dashboard bundles load lazily. Refresh, notifications, directory loading and account details have separate modules. The tenant overview presents rent, current lease, booking and maintenance tasks.
- Maintenance supports repair scheduling and status/actor/note/schedule history. Shared focus styles and reduced-motion support apply across the frontend.
- Dated migrations use a checksum ledger, locking and transactions. Backups include the database, uploads and SHA-256 manifests. Health/readiness checks, request IDs, sanitized errors, graceful shutdown and CI checks are provided.

Notifications reconcile stored state when an account polls. Several changes entirely between polls can produce one final-state notification. Payment and maintenance audit tables retain their event history.

## Release procedure

1. Back up the database and uploads before deployment.
2. Install dependencies with `npm ci` in both applications.
3. Run `npm run db:migrate` from the backend; build and test the frontend.
4. Restart the API and serve the updated frontend assets together.

Name new migrations `YYYYMMDD-description.sql`. Never edit an applied migration. The runner checks checksums and does not replay historical non-dated setup files. Use `db:setup` only for initial provisioning.

## Production configuration

Keep deployment values outside Git; `.env` stays local.

| Setting | Purpose |
| --- | --- |
| `NODE_ENV=production` | Restrict cross-origin access to configured origins |
| `APP_PUBLIC_URL=https://your-domain.example` | Public frontend origin for email links |
| `CORS_ORIGINS=https://your-domain.example` | Allowed frontend origins, comma-separated |
| `JWT_SECRET` | Strong signing secret; the server fixes the access-token lifetime |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE` | PostgreSQL connection |
| `RESEND_API_KEY`, `INVITATION_EMAIL_FROM` | Mail credentials and authorized sender on a verified domain |
| `PG_BIN` | Optional PostgreSQL client-tools directory; Windows installations are auto-discovered, otherwise PATH is used |
| `BACKUP_DIRECTORY` | Restricted backup destination outside uploads |

Recovery, invitation and availability emails require working mail delivery. Without a verified sender domain, recovery delivery is not ready for general users. The recovery-request response deliberately remains the same regardless of account/delivery status. Tests mock delivery and do not send real emails.

Use HTTPS and reverse-proxy `/api` and `/uploads` from the frontend origin. Never expose the uploads folder directly: document requests must reach API authorization. Restrict direct API access appropriately; forwarding headers are trusted only from loopback proxies. Configure the frontend host's Content Security Policy for its deployment. API responses include anti-sniffing/frame/referrer headers and request IDs. Keep logs and backups private.

## Backup and restore

Install compatible PostgreSQL client tools. Use the actual installed tool path on your host.

```powershell
$env:PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
npm run backup
npm run backup:verify -- --source 'C:\Backups\KALIrent\archive-folder'
```

Backups include the application�s `public` schema and uploads; other database schemas need separate backup procedures. New archives contain `database.dump.enc`, encrypted files under `uploads/` and an encrypted `manifest.json` payload. `BACKUP_ENCRYPTION_KEY` is required. Failed backups have an `INCOMPLETE` marker and are refused by restore. Keep the recovery key separate from restricted off-machine backup storage and retain multiple generations.

Schedule `npm run backup` with Windows Task Scheduler or cron, supplying the correct working directory and environment. Scripts alone do not activate scheduling or off-machine storage.

Pause writes during backup, or use coordinated storage snapshots, for a consistent database/uploads pair. A live database dump is consistent internally; separately copied files can change while the backup is running.

Restore into a separate, pre-created database and an empty upload directory:

```powershell
npm run restore -- --source 'C:\Backups\KALIrent\archive-folder' --target-db kalirent_restore_check --upload-dir 'C:\Backups\KALIrent\restore-check-uploads' --confirm-restore
```

The tool verifies hashes first, refuses the active application database and requires an empty upload target. Verify login, documents, images and payment history in the isolated restore before switching production configuration. Repeat restore drills regularly.

## Monitoring and CI

- `GET /api/system/health`: process health without account data.
- `GET /api/system/ready`: database readiness and, in production, exact release migration checksums/required tables; 503 if unavailable or incompatible.
- Responses include `X-Request-Id`; failing requests log method/path/status/duration. Correlate request IDs with server logs. Never log receipt contents, authorization headers or credentials.
- `.github/workflows/checks.yml` runs tests, migrations against a CI database, the frontend build and mocked responsive browser checks.
- Generated verification logs and screenshots belong under ignored `artifacts/`.

## Local verification, October 30, 2026

- 583 backend unit tests, 43 PostgreSQL integration tests, 805 frontend tests and 7 organization checks passed.
- 300 browser checks passed across system flows, maintenance, session expiry, tenant/owner payments and the admin overview.
- Production build passed. Lazy routes reduced the initial bundle to approximately 476 KB, below the 500 KB initial warning budget. Four existing component stylesheets still exceed their 10 KB warning budgets; they do not block the build.
- Both dependency trees reported zero known vulnerabilities. The frontend lockfile passed a normal `npm ci` dry run after aligning Angular patch versions.
- A local database/uploads backup was verified and restored into a disposable database, including 61 uploaded files. The disposable restoration was removed after verification.
- Fresh provisioning and two repeat migration runs passed in a separate disposable database. Existing installation migrations were applied successfully.
- Read-only smoke checks against the restarted API passed for all three account roles. No test sent real payments or emails.

Deployment still needs an authorized mail sender on a verified domain, external backup scheduling/off-machine storage, and HTTPS/reverse-proxy configuration.

See [the November 14 release checks and deployment procedure](DEPLOYMENT-FIXES-2026-11-14.md) for persistent uploads, preflight, provisioning, E2E and bounded load commands.

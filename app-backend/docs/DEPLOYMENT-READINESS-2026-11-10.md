# Deployment readiness review — November 10, 2026

**Decision: ready for further staging validation, not yet signed off for public deployment.**

The core application has substantial automated coverage. Authentication, bookings, leases, manual receipt payments, utility splitting, deposits, maintenance, messages, invitations, and support have backend tests. The production frontend builds. The remaining release risks are migration history drift, unreliable older browser tests, and production operations that cannot be verified from a local workspace.

This was an assessment, not a feature rewrite. No application code or credentials were changed. The active application database was inspected read-only. Integration tests use temporary data/isolated schemas. The provisioning rehearsal created and removed its own disposable database. No real emails, payments, or account changes were initiated.

## Results

Environment: Windows, Node v24.6.0, npm 11.5.1, local PostgreSQL, production Angular assets, installed Edge for browser tests. Results describe this working tree and installed lockfiles, not an independently deployed host or clean Linux installation.

| Check | Result | Evidence |
| --- | --- | --- |
| Backend unit tests: `npm test` | **670 passed** | [Log](../artifacts/deployment-review-20261110/backend-unit.log) |
| PostgreSQL integration tests | **202 passed** | [Log](../artifacts/deployment-review-20261110/integration.log) |
| Tooling checks | **8 passed** | [Log](../artifacts/deployment-review-20261110/tooling.log) |
| Frontend, exact CI test command | First run: **1,006 passed, 1 failed**. Repeat: **1,007 passed**. | [First](../artifacts/deployment-review-20261110/frontend-unit.log), [repeat](../artifacts/deployment-review-20261110/frontend-ci-repeat.log) |
| Isolated owner-overview test file | **13 passed** | [Log](../artifacts/deployment-review-20261110/frontend-isolated.log) |
| Production frontend build | **Passed with 5 budget warnings** | [Log](../artifacts/deployment-review-20261110/production-build.log) |
| Fresh database setup → migrate → migrate again | **All 3 steps passed**; disposable database removed | [Results](../artifacts/deployment-review-20261110/database-provision.json) |
| Existing database migration ledger | **1 checksum mismatch**, no unapplied or missing-source dated migrations | [Redacted inspection](../artifacts/deployment-review-20261110/configuration.json) |
| Direct API smoke checks | **9 checks passed**: health, readiness, unauthenticated access rejection, 404, headers, untrusted-origin CORS | [Results](../artifacts/deployment-review-20261110/api-smoke.json) |
| Existing encrypted backup integrity | **Passed**, database archive and **71 uploaded files** verified | `npm run backup:verify -- --source backups/2026-11-09T06-45-57-539Z` |
| Backend dependency audit | **0 known vulnerabilities**, including development dependencies | [Audit](../artifacts/deployment-review-20261110/backend-audit.json) |
| Frontend production dependency audit | **0 known vulnerabilities** | [Audit](../artifacts/deployment-review-20261110/frontend-production-audit.json) |
| Frontend full dependency audit | **16 moderate affected packages**, 0 high/critical; development-tool dependency chain | [Audit](../artifacts/deployment-review-20261110/frontend-audit.json) |

Audits are time-specific registry results and are not proof that the application has no vulnerabilities. Ignored local artifacts are available in this workspace; they are not included in a Git checkout.

### Browser coverage

All browser scenarios use mocked APIs. They test actual built UI behavior, but do not establish end-to-end correctness against the real backend.

| Focused scenario | Result |
| --- | --- |
| System improvements, also used by CI | **14 checks passed** |
| Session renewal, idle warning, expiry, role-specific behavior | **84 checks passed** |
| Combined monthly rent/utilities invoice flow | **40 checks passed** |
| New-message composition | **60 checks passed** |
| Tenant payment layout and details | **56 checks passed** |
| Sign-in layout | Failed at **568 × 320** with the validation message visible: document height **343px**; 23px vertical overflow |
| Owner sign-up layout | Stale scenario expects a government-ID field on initial sign-up; the current UI uses later owner onboarding |
| Property creation | Stale `.compact-property-create` selector; the actual two-step form opens in the captured page |
| Room creation; maintenance | Scenarios lose their mocked session after a subsequent navigation and reach login |
| Owner payment layout | Stale `.history-status select` query returns `null` after filter UI changes |
| Owner-recorded payment | Fails the post-payment duplicate/“already paid” assertion at scenario line 130; first cash submission assertions completed. Needs investigation before browser sign-off |

The five passing focused suites completed **254 checks**. See [core results](../artifacts/deployment-review-20261110/browser-core-results.json) and [workflow results](../artifacts/deployment-review-20261110/browser-workflows-results.json) for individual logs and exact failures.

The default broad browser command also fails at owner → Rooms after navigation redirects its synthetic user to login. The separate support browser script fails before loading a support record. Both still seed legacy `bhms_token` / `bhms_user` localStorage authentication. The application now restores sessions through `/api/auth/session`, and clears legacy storage. These failures are coverage/harness problems, not evidence that real users cannot sign in. They must still be resolved rather than ignored.

## Fix before public launch

### 1. Repair existing migration history

**Resolved November 12, 2026:** the listing-photo mismatch was caused solely by LF-to-CRLF conversion. Restoring LF reproduced the stored checksum exactly, without changing SQL content or existing ledger entries. The standard migration runner now passes, including a repeat run. The findings below describe the original November 10 assessment. See [repair details](MIGRATION-LINE-ENDINGS.md).

**Confirmed blocker for upgrading the current database.** The ledger checksum for `20261108-z-property-listing-photos.sql` differs from its current source content. The migration runner deliberately rejects this situation. Fresh provisioning succeeds, so this is distinct from an installation failure.

Relevant files: [migration runner](../scripts/database/migrate.js), [migration](../database/migrations/20261108-z-property-listing-photos.sql).

Restore the exact originally applied migration from trusted version history, then place subsequent changes in a new additive migration. Compare schemas/data and rehearse the upgrade on a restored database copy. Do not edit the ledger checksum merely to suppress the error, and do not run `db:setup` over an existing production database.

**Acceptance:** upgrade a copy of the current database with `db:migrate`, then rerun it successfully without applying changes.

### 2. Stabilize the release test gate

**Confirmed intermittent test failure.** [Owner overview test](../../app-ui/src/app/components/dashboard/overview/owner/owner-overview.spec.ts) assigns `dialog.showModal` directly. In the failing full run this property is read-only. The isolated file and repeat full run pass, pointing to dialog-mock/test-order isolation rather than a reproduced production defect.

Standardize dialog mocks with correctly restored property descriptors and avoid leaking prototype changes between tests. Update browser authentication fixtures to model the cookie/session flow across navigation, and update stale selectors/flow expectations. Investigate the owner-recorded-payment duplicate assertion separately; do not weaken it merely to obtain a green result.

[Current CI](../../.github/workflows/checks.yml) runs only the system-improvements browser scenario. Add maintained sessions, registration/onboarding, property/room creation, bookings, owner cash recording, receipt review, utility/deposit, maintenance, messages, and support workflows to the release gate. Add an actual UI → API → disposable PostgreSQL end-to-end suite alongside mocked layout tests.

**Acceptance:** repeated clean CI runs pass; critical browser flows complete after page reload and across all three roles, including duplicate/concurrent payment handling.

### 3. Configure and verify the production host

**Local configuration is still development configuration.** `NODE_ENV` is not production and `APP_PUBLIC_URL` is localhost over HTTP. This is expected locally; these settings must not be copied into the live environment.

Positive findings: the runtime PostgreSQL role is not a superuser, cannot create databases/roles, and cannot bypass row security. Separate migration credentials are configured. Signing/auth/backup keys have the required formats and are distinct. The sender is configured on a non-Resend-test domain. None of these checks verifies remote sender activation, key secrecy, or hosting configuration.

Before release:

- Configure `NODE_ENV=production`, the real HTTPS `APP_PUBLIC_URL`, exact allowed origins, and verified TLS for a remote database. Supply secrets through hosting configuration, separately from Git and build output.
- Serve the built frontend and proxy `/api` and `/uploads` on the same HTTPS origin. The current [frontend interceptor](../../app-ui/src/app/services/backend-origin.interceptor.ts) depends on that arrangement in production. Two unrelated frontend/backend hostnames need an explicit compatible proxy/configuration design.
- Keep backend upload authorization in the request path; never expose private permit, identity, support, or receipt files through an unrestricted static storage route.
- Mount persistent storage at the configured backend uploads directory, or implement an authenticated object-storage adapter. Test a redeploy/restart and confirm existing images remain accessible only to authorized users.
- Verify direct links and reloads for `/dashboard`, `/auth/claim`, password recovery, and onboarding. Configure SPA fallback without sending HTML for missing API routes.
- Rotate credentials, administrator passwords, authenticator seeds, or other secrets that were previously exposed in screenshots/logs. Set up production administrator MFA and store recovery codes separately.

The repository includes a [production validator](../src/config/security-environment.js) and an [Nginx example](examples/nginx-security.conf); neither activates a hosting provider automatically. Angular's [deployment guidance](https://angular.dev/tools/cli/deployment) explains production hosting and routed-page fallback. Session checks should also be exercised under HTTPS with the real proxy/cookie setup; see [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

**Acceptance:** real staging HTTPS login, renewal, logout, MFA, uploads, invitations, and deep-link reloads pass for tenant, owner, and admin. Database ports and migration credentials are inaccessible to the public application.

### 4. Prove backup recovery and operational monitoring

The existing encrypted archive verifies, but **this review did not restore it**. Two local backup archive folders were found. This does not prove off-machine storage, an automated schedule, retention, or recovery time.

Add or verify:

- Scheduled encrypted database **and upload** backups to separate storage, with failure alerts and a protected recovery copy of the encryption key.
- A full restore drill into an isolated database and upload directory. Verify record counts, uploaded-file access, and a representative payment/lease relationship after restoration. Document recovery point and recovery time targets.
- External uptime checks for `/api/system/health` and `/api/system/ready`, plus alerts for 5xx errors, failed email jobs, database/pool exhaustion, storage use, and repeated authentication failures.
- A supervised API process with restart policy, deployment rollback steps, and controlled migration execution. Graceful shutdown already exists in [server.js](../src/server.js).

**Acceptance:** a teammate can restore a working system from the written runbook and receive a test failure alert.

### 5. Complete staging email and user-journey acceptance

Mail configuration is present; actual delivery was deliberately not exercised. Verify sender/domain activation, delivery and retries for owner verification, password-reset OTP, lease invitations, owner review outcomes, and room-availability waitlist alerts. All links must use the live domain.

Run a controlled staging journey: register owner → verify email/identity → admin approval → property with public photos/private permit → room → tenant booking → owner acceptance/lease → rent/utility/deposit payment → owner confirmation → tenant notification → maintenance/support exchange. Include denied access by another tenant/owner and duplicate submissions.

Test real Android Chrome and iPhone Safari, keyboard navigation, image uploads from a camera, slow/offline recovery, and expiry while a form is open. Edge viewport emulation does not validate native mobile pickers, Safari behavior, or actual device keyboards.

**Acceptance:** documented results for all roles on the deployed staging environment, with no real-money transactions required.

## Improvements to prioritize next

| Improvement | Finding and recommended action |
| --- | --- |
| Smaller, paginated record APIs | Payments, leases, maintenance, support lists and support thread history currently return unbounded result sets in relevant routes. Add bounded server pagination/cursors and load older history incrementally. User-directory pagination already provides an example. |
| More efficient live updates | [Revision endpoint](../src/features/system/dashboard-updates.routes.js) hashes aggregated scoped records using `jsonb_agg(to_jsonb(...))`. A small response still requires database scans/serialization. Load-test realistic record volumes and concurrent polling users; consider indexed revision/version counters or events. No production latency claim was measured here. |
| Explicit database limits | [Pool configuration](../src/config/database.js) does not declare connection acquisition or statement timeouts. Set deployment-appropriate pool limits and bounded timeouts; test saturation/recovery. |
| Upload resource limits | Authenticated JSON parsing allows up to 40 MB. Validate concurrent-upload memory/CPU behavior, proxy request limits, and storage quotas. Existing image decoding/count/format checks are useful but do not substitute for load testing. |
| Dependency maintenance | The 16 moderate frontend audit entries are affected packages in Angular CLI's tooling dependency chain, including `glob`/`minimatch`; they are not 16 independent runtime exploits. Update compatible tooling/transitives and rerun tests/audit. Do not blindly apply the audit's suggested downgrade to Angular CLI 16 or `npm audit fix --force`. See [npm audit documentation](https://docs.npmjs.com/cli/v11/commands/npm-audit/). |
| Frontend size and CSS | Initial bundle is 500.30 kB against a 500 kB warning. Four component styles exceed 10 kB warnings: app 12.90 kB, owner leases 13.34 kB, tenant bookings 12.34 kB, maintenance 10.41 kB. Consolidate duplicate styles and measure mobile loading before changing budgets. |
| Very short mobile landscape | Sign-in with an error exceeds 568 × 320 by 23 px. Reduce nonessential header spacing at low heights, or intentionally allow usable scrolling with the keyboard; never hide overflow and strand controls. This is polish, not a reproduced inability to authenticate. |
| Operational documentation | Publish clear support/contact, privacy/retention, receipt-verification, deposit/refund, and account-recovery instructions. Describe that payments are recorded/verified manually; the app does not itself transfer money. |

## What is needed to call the system complete

Do not add more major modules before launch. The current business modules already cover the principal rental workflows. Prioritize these concrete release deliverables:

1. Repaired and rehearsed existing-database migration path.
2. Repeatable green tests with maintained browser and real API-backed end-to-end coverage.
3. A configured HTTPS staging/production environment with persistent private uploads and secret separation.
4. Verified production-domain mail delivery and complete three-role acceptance testing.
5. Automated off-machine backups, an isolated restore rehearsal, monitoring, and rollback/recovery runbooks.
6. A documented dependency-risk decision and fixes for any confirmed workflow failures.

This assessment is not a penetration-test certification or proof of production capacity. Live hosting, external mail delivery, off-machine recovery, high-concurrency behavior, and real-device acceptance remain unverified.

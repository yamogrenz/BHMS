# Deployment readiness audit — November 13, 2026

> Historical audit. See [the November 14 fixes and current release checks](DEPLOYMENT-FIXES-2026-11-14.md) for resolutions. The disposable provisioning drill was rerun during repairs; its original failure is retained in the linked diagnostic log.

**Decision: not ready for public deployment. Continue in local development or controlled staging until the release blockers below are resolved.**

The application has substantial passing coverage, including authentication, role separation, booking capacity, payment review, utility splitting, permits and private attachments. However, passing feature tests currently hides a fresh-install failure, an older payment endpoint with weaker validation, and a failing CI gate.

This audit did not change application code, credentials, real accounts or existing payment records. The application database was inspected read-only. Integration tests and the payment reproduction used temporary tables or isolated schemas. Provisioning and restore drills used newly created disposable databases, which were removed. Restored uploaded files were confined to a disposable audit folder and removed after the drill. No real email or payment transfer was initiated; the existing backend process was not restarted.

## Executed checks

Environment: Windows, Node 24.6.0, npm 11.5.1, installed PostgreSQL and headless Edge. Results apply to the current working tree and installed dependencies. They are not a hosted-production certification or a clean Linux CI run.

| Check | Result | Evidence |
| --- | --- | --- |
| Backend unit suite | **681 passed, 0 failed** | [Log](../.private/deployment-audit-2026-11-13/backend-unit.log) |
| PostgreSQL integration suite, serial execution | **311 passed, 0 failed** | [Log](../.private/deployment-audit-2026-11-13/backend-integration.log) |
| PostgreSQL integration suite, exact CI command | **311 passed, 0 failed** using `npm run test:integration` | [CI-command log](../.private/deployment-audit-2026-11-13/backend-integration-ci.log) |
| Frontend suite using the CI command | **1,224 passed, 0 failed, 118 files** | [Log](../.private/deployment-audit-2026-11-13/frontend-tests.log) |
| Tooling / production-policy suite | **7 passed, 1 failed** | [Log](../.private/deployment-audit-2026-11-13/tooling.log) |
| Production frontend build | **Passed with 8 budget warnings**; initial bundle 527.29 kB, estimated transfer 121.49 kB | [Build log](../.private/deployment-audit-2026-11-13/production-build.log) |
| Browser matrix | **16 of 27 scenarios passed**; passing scenarios completed **976 layout checks** | [Results](../.private/deployment-audit-2026-11-13/browser-results.json) |
| Backend full dependency audit | **0 reported vulnerabilities** | [Audit](../.private/deployment-audit-2026-11-13/backend-dependencies.json) |
| Frontend full dependency audit | **0 reported vulnerabilities**, including development packages | [Audit](../.private/deployment-audit-2026-11-13/frontend-dependencies.json) |
| Installed direct dependencies | `npm ls --depth=0` completed for both applications | [Backend](../.private/deployment-audit-2026-11-13/backend-install.json), [frontend](../.private/deployment-audit-2026-11-13/frontend-install.json) |
| Existing database migration ledger | **26 applied; 0 checksum mismatches, 0 pending, 0 missing source files** | [Redacted inspection](../.private/deployment-audit-2026-11-13/configuration.json) |
| Fresh setup → migrate | **Failed**, independently reproduced with exact SQL error | [Provisioning](../.private/deployment-audit-2026-11-13/database-provision.json), [diagnostic log](../.private/deployment-audit-2026-11-13/diagnostic-diagnostic.log) |
| Encrypted backup integrity | **Passed**, database archive and **71 uploaded files** verified | [Recovery results](../.private/deployment-audit-2026-11-13/recovery-results.json) |
| Restore → upgrade → repeat upgrade | **All passed after supplying PG_BIN for the audit process**; disposable targets removed | [Recovery results](../.private/deployment-audit-2026-11-13/recovery-results.json) |
| Direct API smoke checks | **9 passed**: health/readiness, unauthenticated rejection, 404, security headers and untrusted-origin CORS | [Results](../.private/deployment-audit-2026-11-13/api-smoke.json) |
| Targeted legacy-payment reproduction | **Confirmed validation bypass** | [Reproduction log](../.private/deployment-audit-2026-11-13/legacy-payment-repro.log) |

The first sandboxed backend test attempts could not launch workers (`spawn EPERM`). The authorized runs outside the sandbox produced the actual results above; those permission errors are not application failures. Dependency audits are time-specific registry results and do not prove the application has no security defects.

Raw evidence is stored in the ignored `.private/deployment-audit-2026-11-13/` directory in this workspace. It is not included in a Git checkout.

## Fix before deployment

### P1 — Fresh database installation fails during migration replay

**Confirmed release blocker.** `npm run db:setup` executes all dated migrations inside setup but does not populate `schema_migrations`. The next `npm run db:migrate` replays them. At `20261113-payment-acknowledgments.sql`, PostgreSQL raises:

```text
42P07 relation "payment_acknowledgments" already exists
```

The migration creates tables, functions and triggers without replay guards. This affects the exact setup → migrate sequence in the backend CI job and a new hosting database. The general migration command suppresses the SQL detail, so its ordinary output only says migration failed.

Sources: [setup loop](../scripts/database/setup-database.js:25), [acknowledgment migration](../database/migrations/20261113-payment-acknowledgments.sql:2), [migration runner](../scripts/database/migrate.js), [CI](../../.github/workflows/checks.yml).

**Recommended fix:** give dated migrations one authoritative runner and ledger. Ensure setup either delegates to that runner or records the exact migrations it applies atomically. Preserve already-applied migration bytes and existing ledger entries. Do not repair this by clearing a real database or blindly changing stored checksums.

**Acceptance:** on a disposable empty database, setup → migrate → migrate again all exit successfully; a restored existing database upgrades and repeats successfully. Add this sequence as a regression test.

The earlier listing-photo checksum mismatch is resolved: the existing database's complete ledger matches source. This new problem is a fresh-install/replay issue, not a recurrence of that mismatch.

### P1 — An older owner payment endpoint bypasses current recording rules

**Confirmed payment-integrity defect.** The owner UI uses `/api/payments/record`, which checks billing context, accepted leases, the remaining amount and confirmation. The older `POST /api/payments` remains reachable for owners/admins and inserts a paid payment with much weaker checks.

A route-level PostgreSQL reproduction submitted the same cash-rent body twice for an owned **pending booking**, without a billing month or received-payment confirmation. Both requests returned **201** and produced two paid records totaling **PHP 19,998**, with `rent_month = null`. These were isolated test records only. The reproduction verifies this route's database behavior; it does not claim an unauthorized user can access another owner's property.

Sources: [legacy creation route](../src/features/payments/payments.routes.js:46), [current validated route](../src/features/payments/owner-payments.routes.js), [evidence](../.private/deployment-audit-2026-11-13/legacy-payment-repro.log).

**Impact:** paid collections can be recorded without settling the correct monthly balance; duplicates and inconsistent financial history can bypass the safeguards shown in the current UI.

**Recommended fix:** retire the legacy recording path or delegate it to the same validated transactional service. Define any permitted miscellaneous payments explicitly. Apply the same safeguards to supported administrator operations.

**Acceptance:** pending/cancelled bookings, missing rent months, missing confirmation, incorrect amounts and duplicate/concurrent rent submissions are rejected consistently through every exposed creation endpoint. Valid payments and utility/deposit/reservation flows still pass.

### P1 — The release gate is failing and browser coverage has drifted

Two failures affect the frontend CI job directly:

- The tooling suite rejects CSS rules in [the global stylesheet import entry](../../app-ui/src/styles.css:39). Move `.upload-privacy-note` and `.privacy-notice-link` into an appropriate imported stylesheet while preserving order and appearance.
- The CI browser scenario fails at [the payment-history assertion](../tests/browser/system-improvements-scenario.cjs:152). It expects older timeline/print/refund markup. Update the scenario to exercise the current expandable timeline and refund dialog, including the confirmation step.

The broader matrix also has stale selectors, synthetic sessions lost on navigation, missing legal choices and obsolete upload-help text. These are test defects or coverage gaps unless a corresponding application defect is reproduced; they must not be reported as eleven broken user workflows.

**Recommended fix:** maintain one session fixture, use accessible selectors tied to intended behavior, and update test data for privacy acknowledgments and the current account/permit/payment flows. Add maintained critical scenarios to CI rather than running only `system-improvements`.

**Acceptance:** the complete CI pipeline is green from a clean checkout, and current critical browser workflows pass repeatedly after reload and role changes. Keep actual UI → API → disposable PostgreSQL end-to-end tests alongside mocked layout tests.

### Production-host acceptance is still outstanding

The inspected local settings are development settings: production mode is off and the public URL is HTTP localhost. This is expected for local development, but it is not a deployable configuration.

Positive checks: signing/authentication/backup keys have the required formats and are distinct; the runtime database role is not a superuser, cannot create databases or roles, and cannot bypass row security. Separate migration credentials are configured. No `.env` file was found among currently tracked environment files.

Before launch, verify on the intended host:

- HTTPS, the real public origin, exact CORS settings, Secure cookies, proxy forwarding, SPA deep links, and `/api` and `/uploads` on the same origin. The frontend interceptor depends on this proxy arrangement; hardcoded development API strings are rewritten for non-local hosts.
- A production runtime role with only required privileges; migration credentials supplied only to migration jobs; verified TLS for a remote database.
- Persistent upload storage that survives redeploys. Private uploads must pass through application authorization; do not expose the storage folder as an unrestricted static directory.
- Actual registration, password-change/reset OTP delivery, administrator MFA/recovery, sign-out/revocation and private-file access under HTTPS. Automated email tests mock the provider and do not establish delivery to a real inbox.
- `ffprobe` for video validation and PostgreSQL backup/restore tools. `ffprobe` is available locally. `pg_restore` is installed but absent from the current command path/configuration: the first restore attempt failed until PG_BIN was supplied for the audit process. No saved environment configuration was changed.
- Off-machine encrypted backups, key recovery, retention, job/worker failure alerts, uptime/error monitoring and a documented rollback procedure.

The backup dated November 9 restored successfully, upgraded, and upgraded again after the tool path was supplied. That establishes a local restore/migration rehearsal. It does not establish production backup scheduling, recovery time objectives or full functional acceptance of a deployed restored system.

## Browser matrix details

All scenarios use actual production Angular assets with **mocked APIs**. They cover desktop/mobile geometry and UI behavior, not a real browser-to-production-backend connection. The 976 count includes only fully passing scenarios; partial checks in failing scenarios are excluded. No scenario timed out.

| Scenario | Result / diagnosis |
| --- | --- |
| Session expiry/renewal | Passed, all roles |
| Account security | Passed, all roles |
| Privacy and acknowledgments | Passed |
| Tenant bookings | Passed |
| Reservation payments | Passed |
| Combined monthly invoices | Passed |
| Owner-recorded payments | Passed through the current UI path; does not cover the legacy API defect above |
| Utility bills and supporting photos | Passed |
| Issued payment acknowledgments/refunds | Passed |
| Maintenance | Passed |
| Message composition | Passed |
| Permit renewals | Passed |
| Property discovery | Passed |
| Owner overview | Passed |
| Tenant payment layout | Passed |
| Homepage | Passed |
| Default broad suite | Failed: synthetic owner session lost on navigation to Rooms; redirected to sign-in |
| System improvements / CI scenario | Failed: stale payment-history assertion, then old refund markup later in the scenario |
| Sign-in | Failed the no-scroll assertion at 844 × 390 with the error visible: document height 404px. **Confirmed minor layout overflow**, not a reproduced sign-in/authentication failure |
| Sign-up | Failed: fixture omits current legal acknowledgments; later expectations also describe the older owner-registration flow |
| Property creation | Failed: stale `.compact-property-create` selector; the current two-step form is present in the captured page |
| Room creation | Failed: synthetic session restoration after navigation |
| Owner bookings | Failed: stale search-input selector after inline search moved |
| Leases | Failed: old filter-label-count assertion; search is now separate from the three filter fields |
| Receipt submission, older scenario | Failed: old `.payment-tools` expectation and absent monthly-bill fixture; the maintained monthly-invoice scenario passed |
| Owner payment layout | Failed: obsolete `.history-status select` query returns null |
| Support browser script | Failed: upload-help assertion still requires photo text `10 MB`; the current help says photos are optimized automatically. Its combined geometry/text assertion cannot identify a layout defect by itself |

Detailed logs are named `browser-<scenario>.log` under the evidence directory.

## Improvements after the blockers

1. **Performance and scale:** dashboard polling defaults to every five seconds. `/api/dashboard/revision` calculates nine aggregate fingerprints, including full record snapshots, and several list APIs return whole histories without pagination. Add bounded pagination and cheaper change tracking; measure realistic concurrent users, large histories, uploads and slow-network behavior. This audit did not perform a load/stress test and cannot give a supported-user capacity.
2. **Upload resource controls:** keep the existing type/size/duration validation, but add deployment-level request/concurrency controls and storage quotas. Large authenticated JSON bodies and concurrent image decoding need memory/CPU measurements on the intended server.
3. **Build size:** initial assets exceed the 500 kB warning budget. Seven component stylesheet warnings also remain: maintenance, app shell, support dialogs, tenant bookings, toolbar, owner leases and utility bills. Consolidate duplicated styles and lazy-load where useful; do not simply raise all budgets. The build remains below its error budgets.
4. **Input validation:** `GET /api/rooms?boardingHouseId=abc` returns 500 instead of a 400 validation response. A parameterized SQL-injection-shaped value also returns a generic 500; no SQL detail was exposed. Validate query inputs before querying. [Evidence](../.private/deployment-audit-2026-11-13/negative-api.json)
5. **Repository data hygiene:** 61 files under `uploads/` remain tracked by Git despite ignore rules: 55 under `room`, six under `other`. Their contents were not inspected or classified as sensitive. Review them, keep user uploads in persistent storage, and remove them from the source index without deleting required live files. If private information is found, assess repository history and access too. Adding `.gitignore` does not untrack existing files.
6. **Operational diagnostics:** the migration runner hides the failing migration/SQL error; log a safe migration filename, error code and sanitized diagnostic server-side. `/ready` currently checks only `SELECT 1`, so it does not detect missing migrations, unavailable media validators or stopped workers. Keep liveness lightweight and add appropriate release/preflight/readiness checks.
7. **Short-screen UX:** permit ordinary vertical scrolling when necessary, or reduce sign-in spacing on short landscape screens. Avoid hiding overflow just to satisfy the layout test. Test text zoom, keyboard access and actual mobile browsers before launch.

## Release acceptance order

1. Fix the migration ownership/ledger problem and add a fresh-install regression test.
2. Close the legacy payment validation gap and add endpoint-level/concurrency regression coverage.
3. Fix the stylesheet organization failure and update obsolete browser fixtures/assertions without weakening business rules.
4. Obtain a green clean-checkout CI run, including fresh provisioning and maintained critical browser scenarios.
5. Deploy to staging with the actual HTTPS/proxy/email/storage setup; test real tenant, owner and administrator journeys without mocked APIs.
6. Measure load/resource use, exercise backup and rollback on the deployment environment, and enable monitoring before accepting public users.

**Reassess readiness after these checks pass.** A successful build or high test count alone is not the deployment acceptance gate.

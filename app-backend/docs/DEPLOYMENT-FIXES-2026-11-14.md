# Deployment fixes and release checks — November 14, 2026

This is the follow-up to [the November 13 audit](DEPLOYMENT-READINESS-2026-11-13.md). The confirmed release-blocking application defects are repaired and covered by regression checks in the current working tree. Production-host acceptance is a separate gate: local checks do not establish HTTPS, real email delivery, off-machine backup scheduling or hosted capacity.

## Changes

| Finding | Resolution |
| --- | --- |
| Fresh setup replayed dated migrations | Setup and upgrades share an immutable checksum ledger, advisory lock and transactional runner. Setup refuses an already initialized database. Fresh setup → migrate → repeat succeeds. |
| Legacy owner/admin payment creation bypassed billing rules | Owner/admin `POST /api/payments` returns `410 LEGACY_PAYMENT_RECORDING_REMOVED`; supported recording uses the existing validated `/api/payments/record` flow. Tenant receipt submission remains available. Endpoint regressions cover repeated legacy requests without inserting money records. |
| Failing stylesheet organization and asset budgets | Shared privacy styles moved into an imported stylesheet. Dashboard-only styles load with the dashboard; oversized stylesheets were split at complete rule boundaries without increasing budgets. Initial assets fell from 527.29 kB to 359.62 kB. |
| Test database permissions | Integration tests now provision a disposable database with migration-job credentials and remove it afterward. The production runtime role retains its restricted permissions. Shared temporary-table queries are serialized explicitly to avoid the deprecated PostgreSQL client queue. |
| Stale browser fixtures and controls | Cookie-session fixtures survive navigation/reload. Scenarios exercise current registration/legal choices, inline filters, dialogs, timeline expansion and final refund confirmation. A maintained 27-scenario runner is now a CI gate. |
| Missing real UI/API/database coverage | A disposable-database browser test covers real HttpOnly sign-in, owner utility photos, tenant private-photo access and receipt submission, owner confirmation, acknowledgment issuance and actual PDF output. It uses no HTTP response mocks or real email/payment transfer. |
| Dashboard revision polling scanned full histories | A new account-scoped counter table and transactional change triggers replace repeated full-history fingerprints in upgraded schemas. Revision reads return at most nine counters per account. Related tenant/owner changes and utility charges invalidate the right topics. |
| Upload memory/CPU/storage pressure | Large authenticated requests are admitted before JSON parsing; small prepared photos also count. Defaults: two simultaneous uploads per API process, one per account, 200 upload requests per account/day persisted in PostgreSQL, 10 GiB upload/database quotas and 256 MiB disk reserve. Image decoding uses one active task, four waiting tasks and a bounded queue wait. Existing photo/video type, size and duration rules remain enforced. |
| Malformed public discovery queries returned 500 | Invalid, repeated or partially numeric property IDs and invalid/reversed rate ranges return 400 before SQL. Shared IDs and monetary parsing reject arrays/objects. |
| Backup tools needed a manual Windows path | Client tools auto-discover installed PostgreSQL on Windows, honor `PG_BIN`, and use PATH on other platforms. Verified remote DB TLS settings propagate to backup/restore. |
| Backup attempted unrelated schemas | Archives explicitly contain the application's `public` schema plus uploads. Unrelated test/other schemas no longer make a restricted-account backup fail; separate schemas need their own backup procedure. |
| Readiness missed incomplete releases | Production startup waits for exact migration checksums and required tables. Readiness returns 503 for incompatible schema; preflight checks configuration, runtime role/revision grants, storage and PostgreSQL/video tools. Shutdown safely handles a pending startup. |
| Uploaded files tracked as source | 61 previously tracked uploads were removed from the Git index. All 61 physical files were preserved. Runtime uploads are ignored and `UPLOAD_DIRECTORY` supports a persistent volume. |

No historical migration bytes or existing checksums were rewritten. The additive `20261114-dashboard-revisions.sql` migration was applied to the existing local database after an encrypted backup was created and verified. Local preflight confirms the release ledger and runtime grants.

## Verification

| Check | Result | Local evidence |
| --- | --- | --- |
| Backend unit tests | **694 passed, 0 failed** | [Log](../.private/deployment-fixes/unit-final-green.log) |
| PostgreSQL integration tests | **317 passed, 0 failed**; disposable database removed | [Log](../.private/deployment-fixes/integration-final-green.log), [result](../artifacts/release-checks/integration/results.json) |
| Frontend unit tests | **1,224 passed**, 118 files | [Log](../.private/deployment-fixes/frontend-full.log) |
| Tooling and production policy | **8 passed, 0 failed** | [Log](../.private/deployment-fixes/tooling-release-green.log) |
| Production frontend build | **Passed, zero budget warnings/errors**; initial 359.62 kB, estimated transfer 100.07 kB | [Log](../.private/deployment-fixes/build-release-final.log) |
| Complete browser matrix | **27 of 27 passed**, zero failures/timeouts | [Log](../.private/deployment-fixes/browser-release-green.log), [results](../artifacts/release-checks/browser/results.json) |
| Real UI / API / PostgreSQL | **Passed**, nine checks, no mocked APIs; disposable database removed | [Log](../.private/deployment-fixes/live-release-green.log), [result](../artifacts/release-checks/live-system/results.json) |
| Fresh setup / migrate / repeat | **All passed**, disposable database removed | [Result](../artifacts/release-checks/database-provision.json) |
| Backup verification / restore / upgrade / repeat | **All passed**, encrypted archive and **74 uploaded files** verified; disposable restore database/uploads removed | [Recovery result](../.private/deployment-fixes/recovery-results.json) |
| Local runtime preflight | **8 checks passed**; intentionally development mode | [Log](../.private/deployment-fixes/preflight-release.log) |
| Direct API security / malformed-input probes | **9 smoke checks and 3 invalid-query checks passed**; invalid queries return 400 | [Smoke](../.private/deployment-fixes/api-smoke.json), [validation](../.private/deployment-fixes/negative-api.json) |
| Bounded real polling baseline | **100 requests**, ten concurrent browser workers, **0 errors**, local p95 **283 ms** | [E2E result](../artifacts/release-checks/live-system/results.json) |
| Bounded readiness CLI probe | **50 requests**, five workers, **0 errors**, local p95 **186 ms** | [Result](../artifacts/release-checks/load.json) |

The authenticated polling baseline ran while other local checks were active; it is not an isolated benchmark or supported-user capacity. The integration suite uses test provisioning credentials, while the E2E API uses the restricted runtime role. Browser layout scenarios use mocked APIs; the separate real E2E flow does not. Edge profile cleanup waits for browser shutdown and retries temporary Windows file locks; cleanup errors cannot skip database/upload teardown.

Evidence is in ignored local directories linked above and is not shipped as source. The November 13 dependency audits reported zero vulnerabilities in both lockfile sets; no dependency versions were changed by these fixes. A clean-checkout GitHub CI run and actual host acceptance remain outstanding.

## Release procedure

1. Preserve the current database, uploads and encryption keys. Use `npm run backup`, then `npm run backup:verify -- --source <archive>`. Pause writes or use coordinated storage snapshots so database and separately copied files represent the same application state.
2. Install locked dependencies with `npm ci` in both apps. Build the frontend and run the checks below on a clean checkout.
3. Apply `npm run db:migrate` with migration-job credentials. For an empty database only, use `npm run db:setup` first. Repeating migrate must succeed; never clear the ledger or edit an applied migration to bypass an error.
4. Ensure the runtime role has SELECT/INSERT/UPDATE on `dashboard_revisions`, and appropriate existing table/sequence grants. `npm run preflight` checks the revision grants. Keep migration credentials out of the production API environment.
5. Set `NODE_ENV=production`, the real HTTPS public origin, verified mail sender, independent secrets and database TLS as appropriate. Use [the configuration example](examples/security.env.example) and [proxy example](examples/nginx-security.conf). Configure `PG_BIN`/`FFPROBE_PATH` explicitly if automatic discovery is unsuitable.
6. Mount an absolute persistent `UPLOAD_DIRECTORY`, outside disposable release directories. Copy existing uploads before switching the path. URLs and access checks remain under `/uploads`; never expose this directory through unrestricted static hosting. Removing uploads from Git does not copy them to a deployment host.
7. Run `npm run preflight` in the production environment; every check must pass. `--local` intentionally allows development settings and is not a production approval.
8. Restart all API instances with the updated frontend assets. Locally, stop the existing backend with Ctrl+C before `npm start`; opening another terminal does not release port 5000.
9. Verify the real tenant, owner and administrator journeys under HTTPS, including email OTP delivery, MFA/recovery, lease/booking changes, private attachments, payment verification and refunds. This application's refund action documents money already returned externally; it does not transfer money.
10. Enable health/readiness checks, error/worker alerts, storage monitoring and scheduled off-machine encrypted backups. Keep recovery keys separately. Rehearse restore into a separate database and empty upload folder before switching traffic.

Useful release commands from `app-backend`:

```text
npm test
npm run test:integration
npm run test:tooling
npm run check:database
npm run test:browser
npm run test:e2e
npm run preflight
```

Build the frontend before the browser/E2E commands. `test:integration`, `check:database` and `test:e2e` need credentials allowed to create disposable databases; they never target the active application database. The E2E test supplies separate temporary upload storage and does not start background mail workers.

For a bounded read-only host baseline, use `npm run test:load -- --base-url=http://127.0.0.1:5000 --requests=100 --concurrency=5`. A remote target requires explicit `--allow-remote`; only test hosts you control. Use `LOAD_ACCESS_TOKEN` in the environment for authenticated paths, never a token in the command line. This probe measures latency/statuses; it is not a full stress or upload-memory test.

## Remaining host and growth acceptance

- The actual hosting target has not been deployed or tested in this task. HTTPS/proxy forwarding, Secure cookies, email provider delivery, administrator recovery, off-machine backup jobs and monitoring need staging evidence. Local development settings were deliberately retained.
- Removing uploads from the current Git index does not erase past commits. Repository history was not rewritten; review the old uploaded files and repository access before making source history public.
- The updated CI workflow has not been run on GitHub during this task. Local results apply to this working tree and installed dependencies, not a clean Linux/Windows runner result.
- Revision polling no longer grows with history size. Some initial history lists still retrieve full account histories; server-side filtering/pagination remains a growth improvement before very large histories. The existing user directory already uses bounded pages. No supported concurrent-user capacity is claimed.
- Upload concurrency/decoder queues are per API process. Before scaling to multiple API instances, add a shared ingress/concurrency policy and test aggregate disk/CPU/memory use. Keep storage alerts below the quota thresholds.
- Run realistic hosted load and mobile/keyboard/text-zoom checks. The local bounded polling baseline does not establish slow-network behavior, upload peak memory or multi-instance capacity.

These remaining gates should be verified before accepting public users; a passing local test suite alone does not establish public deployment readiness.

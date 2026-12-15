# KALIrent backend

Express API for the boarding house management application. Run commands from `app-backend`.

## KALIrent guides

| Guide | Audience | Read or print | Edit |
| --- | --- | --- | --- |
| User Guide | Tenants, property owners, invited managers and administrators | [PDF](docs/guides/KALIrent-User-Guide.pdf) | [Word](docs/guides/KALIrent-User-Guide.docx) |
| System Guide | Maintainers and capstone reviewers | [PDF](docs/guides/KALIrent-System-Guide.pdf) | [Word](docs/guides/KALIrent-System-Guide.docx) |
| Capstone Defense Reviewer | Presenters studying the complete workflow, implementation, test results and oral exam questions | [PDF](docs/guides/KALIrent-Capstone-Defense-Reviewer.pdf) | [Word](docs/guides/KALIrent-Capstone-Defense-Reviewer.docx) |

For a defense walkthrough, start with the reviewer's ten-minute demonstration and use test accounts. The test results describe the working copy on 16 December 2026. Rerun the checks before reporting results for a different build. Update the Word copies and export new PDFs when the corresponding workflows change.

See [Security hardening](docs/SECURITY-HARDENING.md) for verified registration, administrator MFA, browser sessions, production secrets and encrypted-backup requirements.

For Railway's separate Frontend, Backend and Postgres services, follow the
[Railway setup guide](docs/RAILWAY-SETUP.md). The backend Dockerfile includes the
video validator and PostgreSQL client tools; its entrypoint prepares persistent
storage, supports a private database CA, and runs the API as an unprivileged user.

## Folder guide

```text
src/
  app.js                  Express middleware and existing /api routes
  server.js               HTTP listener and availability email worker startup
  config/                 Database, environment loading and stable disk paths
  shared/                 Authentication and common HTTP/database helpers
  features/
    amenities/
    auth/
    bookings/
    images/
    invitations/
    leases/
    messages/
    payments/
    properties/
    rooms/
    system/
    users/
database/
  schema.sql
  migrations/             Existing SQL migrations
scripts/
  database/               Setup, migration and seed commands
  jobs/                   Manual availability email retry
  operations/             Verified database/uploads backup and restore
tests/
  unit/                   Mock-based API and business-rule tests
  integration/            PostgreSQL tests using connection-local temporary tables
  tooling/                Source organization and stylesheet checks
  browser/                Built frontend smoke tests with mock API data
docs/
  examples/               Example configuration, without live credentials
uploads/                  Public photos and authorized private document downloads
backups/                  Local archives, excluded from Git
.private/                 Local-only compatibility/configuration files
artifacts/                Generated browser screenshots and verification output
```

Keep related routes, validation and business rules within their feature. Extract a separate module when it has a clear responsibility; there is no requirement to create controller, service and repository layers for every endpoint. Put truly cross-feature helpers in `src/shared`.

The properties feature still serves `/api/boarding-houses`; moving files does not change the API or database table names. Room image metadata belongs to `rooms`; upload storage belongs to `images`.

Owners choose **Public** or **Hidden** under Listing visibility in Add room and Edit room. Hidden rooms stay in owner inventory and retain existing bookings, leases and payments. They are excluded from public room discovery, new booking/visit requests and availability emails. The current property application accepts submissions without a Mayor’s Permit upload. An administrator must approve the property before an owner can add rooms. A public listing requires at least one room photo. Apply upgrades with `npm run db:migrate`.

## Run

Install dependencies with `npm ci`, keep local configuration in the root `.env`, then run `npm start`. The entry point is `src/server.js`; `src/app.js` exports the Express application without starting a listener or email worker. Importing application routes still initializes the database pool unless it is mocked in tests.

Reservation payment requests also use the existing email worker. See [booking acceptance email behavior and configuration](docs/booking-reservation-emails.md).

`src/config/paths.js` anchors the local payment key, environment configuration and SQL files to this backend folder. Uploads default to `uploads`; set an absolute `UPLOAD_DIRECTORY` for persistent deployment storage. Production environment variables take precedence over `.env`.

Payments use uploaded receipts and owner verification. PayMongo processing has been removed; historical provider fields/tables remain for compatibility. Do not configure gateway credentials for current rent payments.

For an empty database use `npm run db:setup`. For an existing installation use `npm run db:migrate` before starting the updated server. Dated migrations have a checksum ledger and transactions.

User account references now use UUIDv4 `users.public_id`. Apply `npm run db:migrate-user-public-ids` before restarting the updated API, then deploy/refresh the updated frontend. This dedicated command applies only the user-ID migration and is safe to rerun. Existing numeric primary keys and foreign keys are preserved. See [public user IDs](docs/USER-PUBLIC-IDS.md) for the API contract and verification details.

For admin support Archive/Delete actions, apply `npm run db:migrate-support-inbox` before restarting the API. These preferences are personal to each administrator. Delete removes a conversation from that inbox while retaining support history. Archived conversations can be restored from the Support inbox's Archived folder; a new public reply returns archived or removed conversations to the inbox. Private notes do not reopen them.

## Checks

| Command                                       | Purpose                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------ |
| `npm test`                                    | Mock-based backend tests; no application database or real email delivery |
| `npm run test:tooling`                        | Backend source/import checks and frontend stylesheet checks              |
| `npm run test:integration`                    | PostgreSQL regressions in a disposable database; needs provisioning credentials |
| `npm run test:browser` | Complete desktop and mobile browser gate using built assets and mock APIs, including lease archiving and Excel export |
| `npm run test:browser -- --only=system-improvements` | Run one named browser scenario |
| `npm run test:e2e` | Real UI, API and PostgreSQL test for cross-month receipt decline, resubmission, approval and PDF acknowledgment in a disposable database |
| `npm run check:database` | Verify fresh setup, migration and repeat migration in a disposable database |
| `npm run preflight` | Validate production configuration, schema, runtime role, storage and tools |
| `npm run backup` | Create a database and uploads archive |
| `npm run backup:verify -- --source <archive>` | Verify archive hashes without restoring |

The stylesheet checks require the sibling `app-ui` dependencies. Browser checks also require a built frontend at `app-ui/dist/app-ui/browser`. Integration tests create temporary fixtures and mock email delivery; run them separately from the default tests.

See [the deployment fixes and release procedure](docs/DEPLOYMENT-FIXES-2026-11-14.md) for executed results, persistent storage, backups and the remaining hosted acceptance checks.

## Database and maintenance

These are explicit maintenance commands, not part of startup or testing:

`npm run db:migrate-maintenance` adds the maintenance request and update-history tables.

| Command                                 | Action                                                  |
| --------------------------------------- | ------------------------------------------------------- |
| `npm run db:setup`                      | Apply schema and the setup script's existing migrations |
| `npm run db:migrate-payments`           | Apply tenant payment and owner gateway migrations       |
| `npm run db:migrate-platform-payments`  | Add platform linked-owner payment tables                |
| `npm run db:migrate-notifications`      | Apply payment submitter tracking migration              |
| `npm run db:migrate-waitlist`           | Apply availability waitlist migration                   |
| `npm run db:seed-admin`                 | Create or update the seeded administrator               |
| `npm run waitlist:retry -- --retry-now` | Retry availability emails for existing subscribers      |

Database scripts change the configured database. The retry job can send real email. Legacy individual migration commands above remain for earlier installations; they are not the release procedure. Use `npm run db:migrate` for unapplied dated release migrations. Migrations run explicitly, not automatically at server startup.

## Feature documentation

- [Bookings and cancellation](docs/BOOKING-CANCELLATIONS.md)
- [Owner property deletion and deactivation](docs/OWNER-PROPERTY-LIFECYCLE.md)
- [Dashboard notifications](docs/DASHBOARD-NOTIFICATIONS.md)
- [Receipt-based rent payments](docs/RENT-RECEIPTS.md)
- [Equal-split electricity and water bills](docs/ROOM-UTILITY-BILLING.md)
- [System changes, deployment and backup/restore](docs/SYSTEM-IMPROVEMENTS.md)
- [Maintenance requests](docs/MAINTENANCE-REQUESTS.md)
- [Owner overview](docs/OWNER-OVERVIEW-REPORTS.md)
- [Room availability waitlist](docs/ROOM-WAITLIST.md)
- [Tenant lease invitations](docs/TENANT-LEASE-INVITATIONS.md)
- [Tenant visit actions](docs/TENANT-VISIT-ACTIONS.md)

Login and account security: [setup, limits, verification and deployment](docs/login-security.md).

## Ended lease records

Apply `20261122-owner-lease-archive.sql` using `npm run db:migrate` before restarting the API.
Owners use **Leases → Archive → Archived → Restore**. Archive/Restore requires confirmation
and only changes the current property owner's list. GET `/api/leases` still includes archived
records so reports, tenant access and balances keep their existing source data. Owner responses
include `owner_archived_at` and the latest 30 lifecycle events. Reactivation remains a separate
action with the existing tenant, property, permit and room-availability checks.

Owner `DELETE /api/leases/:id` requests are refused. Exceptional deletion is an administrator
maintenance operation, with `confirmDeletion: true`, `recordKind: "mistake"` or `"test"`, a
reason (10–1000 characters), `retentionReviewReference` (5–200 characters), and
`noContractOrDispute: true`. This is an explicit administrator attestation that the applicable
retention period permits deletion and that no external contract, dispute or legal hold exists;
the software cannot validate external documents or determine a legal retention period.
No owner-facing permanent delete button is provided. The server also requires an ended lease,
a completed booking, zero rent/deposit/reservation obligations, no accepted reservation terms,
and no payments (including failed/refunded records), utilities, reservation audit or linked
support cases. Nonzero-value agreements are conservatively retained even if paid.
The booking is retained after exceptional deletion. Append-only lifecycle events preserve
the lease reference, actor, timestamp, action and deletion review reference.

## Administrator system logs

Apply `20261122-system-logs.sql` with `npm run db:migrate`, restart the API, and refresh
the frontend. Administrators can open **System logs** below Support inbox. Owners and
tenants cannot access the page or its API. Activity, Security and System errors have
search, category/result filters, Philippine-time date ranges and 25-entry pages, newest
first. The default range is the last 30 calendar days; one query can cover up to 366 days.
Select an action for its read-only details. There are no edit, delete, clear or export controls.
The log tabs and filter icon sit together at the top right. The filter icon opens the same
responsive popup used by other dashboard tabs. Logs refresh automatically every 10 seconds
while visible, preserving the applied filters, current page and visible records during refresh.
Requests do not overlap; background tabs pause polling and refresh on return. Temporary
failures retain the last records and retry, while authorization failures clear the view.
The adjacent search icon expands an inline field for user, action or reference searches.
Typing waits 300 ms before fetching a new first page, retaining applied filters. Closing
search preserves its query. Click a record, or focus it and press Enter/Space, to open its
full-details card.

`GET /api/system/logs` and `GET /api/system/logs/:source/:id` require an authenticated
administrator. Responses use `Cache-Control: no-store`. Successful list/detail reads
record the administrator, time, tab and selected event in `system_log_access_events`;
results are withheld if that access audit cannot be saved.

The activity view combines existing payment, reservation, permit, owner-verification,
maintenance and lease audit tables. It shows the events those features already record,
not every historical application action. Deleted source records may no longer appear
in joined legacy histories. New lease edits/endings additionally record selected
before/after fields transactionally. Notes are marked changed without their contents.
These new lease changes and access/error events reject updates; lease change evidence
also rejects deletion. Administrators see public record/account references, not internal
database user IDs, account hashes, passwords, OTPs, tokens, documents or payment account numbers.

After restart, failed HTTP requests and selected email/background-job failures emit
structured sanitized errors. Only allowlisted event names, request IDs, route templates,
HTTP methods/statuses and durations are stored. Raw request/error content is excluded.
All accepted error events go to console; database capture is best effort, limited to
60 writes per process per minute and four concurrent writes. Database outages fall back
to console, so this viewer does not replace hosted log collection or monitoring/alerts.

The existing authentication worker runs cleanup at most daily while the backend is
running: authentication events, system errors and log-access records older than 90 days
are removed. Business audit history is retained. Configure any longer-term archival or
external alerts separately. Previously printed terminal errors are not imported.

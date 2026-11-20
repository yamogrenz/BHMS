# KALIrent backend

Express API for the boarding house management application. Run commands from `app-backend`.

See [Security hardening](docs/SECURITY-HARDENING.md) for verified registration, administrator MFA, browser sessions, production secrets and encrypted-backup requirements.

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

Owners choose **Public** or **Hidden** under Listing visibility in Add room and Edit room. Hidden rooms stay in owner inventory and retain existing bookings, leases and payments. They are excluded from public room discovery, new booking/visit requests and availability emails. Public rooms still require property approval and a current verified permit. Existing rooms remain public after `20261120-room-visibility.sql`; apply upgrades with `npm run db:migrate`.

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
| `npm run test:browser` | Complete 27-scenario desktop/mobile browser gate using built assets and mock APIs |
| `npm run test:browser -- --only=system-improvements` | Run one named browser scenario |
| `npm run test:e2e` | Real UI/API/PostgreSQL payment journey in a disposable database, without real emails |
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

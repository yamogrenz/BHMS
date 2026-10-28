# Backend

Express API for the boarding house management application. Run commands from `app-backend`.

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
tests/
  unit/                   Mock-based API and business-rule tests
  integration/            PostgreSQL tests using connection-local temporary tables
  tooling/                Source organization and stylesheet checks
  browser/                Built frontend smoke tests with mock API data
docs/
  examples/               Example configuration, without live credentials
uploads/                  Existing uploaded files, served at /uploads
.private/                 Existing local payment encryption key
artifacts/                Generated browser screenshots and verification output
```

Keep related routes, validation and business rules within their feature. Extract a separate module when it has a clear responsibility; there is no requirement to create controller, service and repository layers for every endpoint. Put truly cross-feature helpers in `src/shared`.

The properties feature still serves `/api/boarding-houses`; moving files does not change the API or database table names. Room image metadata belongs to `rooms`; upload storage belongs to `images`.

## Run

Install dependencies with `npm ci`, keep local configuration in the root `.env`, then run `npm start`. The entry point is `src/server.js`; `src/app.js` exports the Express application without starting a listener or email worker. Importing application routes still initializes the database pool unless it is mocked in tests.

`src/config/paths.js` anchors uploads, the local payment key, environment configuration and SQL files to this backend folder. `.env`, `.private`, and `uploads` stay in their existing locations. Production environment variables take precedence over `.env`.

The PayMongo webhook must retain its raw-body middleware before the JSON parser in `src/app.js`.

## Checks

| Command                                       | Purpose                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------ |
| `npm test`                                    | Mock-based backend tests; no application database or real email delivery |
| `npm run test:tooling`                        | Backend source/import checks and frontend stylesheet checks              |
| `npm run test:integration`                    | PostgreSQL tests; requires configured database access                    |
| `npm run test:browser -- --owner-photos-only` | Browser checks using Edge, built frontend assets and mock APIs           |

The stylesheet checks require the sibling `app-ui` dependencies. Browser checks also require a built frontend at `app-ui/dist/app-ui/browser`. Integration tests create temporary fixtures and mock email delivery; run them separately from the default tests.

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

Database scripts change the configured database. The retry job can send real email. Run only the command needed for the intended environment. Individual SQL migrations remain available in `database/migrations`; this reorganization does not add an automatic migration runner.

## Feature documentation

- [Bookings and cancellation](docs/BOOKING-CANCELLATIONS.md)
- [Dashboard notifications](docs/DASHBOARD-NOTIFICATIONS.md)
- [GCash gateway](docs/GCASH-GATEWAY.md)
- [Maintenance requests](docs/MAINTENANCE-REQUESTS.md)
- [Owner overview](docs/OWNER-OVERVIEW-REPORTS.md)
- [Room availability waitlist](docs/ROOM-WAITLIST.md)
- [Tenant lease invitations](docs/TENANT-LEASE-INVITATIONS.md)
- [Tenant visit actions](docs/TENANT-VISIT-ACTIONS.md)

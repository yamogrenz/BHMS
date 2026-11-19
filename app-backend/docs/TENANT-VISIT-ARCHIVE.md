# Tenant visit request archive

Tenant Visit requests has Active and Archived views. Archive and Restore are available on individual rows, mobile cards, full details and bulk selections (up to 100 records), with confirmation before saving.

- Cancelled and declined visits can be archived immediately.
- Approved visits can be archived 24 hours after their preferred viewing date and time in Philippine time. Missing schedules and upcoming approved visits stay in Active.
- Pending requests must be cancelled before archiving.
- Restore changes visibility only; it never reopens a cancelled/declined visit or changes a viewing schedule.
- Permanent Delete retains the existing restriction to declined/cancelled visits. Approved visits can be archived once eligible, but tenants cannot permanently delete them.

`POST /api/visits/mine/archive` takes `{ archived: boolean, confirmAction: true, visits: [{ id, expectedStatus }] }`. Only the owning tenant can use this route. All selected records are locked and revalidated in one transaction; a mixed unauthorized, stale or ineligible selection changes nothing. Restore is permitted even if an archived record's status later changes. Owner/admin list queries are never filtered by the tenant archive timestamp.

The additive migration `20261116-tenant-visit-archive.sql` creates `visit_requests.tenant_archived_at`. Run `npm run db:migrate` before starting the updated backend on another environment. Existing requests begin unarchived. No visit records are archived or deleted by migration.

Verification:

- `node --test --test-timeout=120000 tests/integration/tenant-visit-archive.integration.test.js`
- Frontend tenant visit actions and owner/tenant visit details specs.
- `node tests/browser/responsive-layout.cjs --tenant-visit-archive-only`

Integration fixtures use an isolated schema; browser scenarios use mocked visits.

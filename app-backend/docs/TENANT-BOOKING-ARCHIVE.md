# Tenant booking archive

Tenants can archive cancelled, declined (`rejected`), expired and completed bookings once payment review and reservation refunds are resolved. Pending requests must be cancelled first. Awaiting payment, payment review, confirmed and checked-in bookings stay in Active.

The My bookings screen has Active and Archived views. Active means **not archived**, so it also includes finished bookings until the tenant archives them. Both views support bulk actions, with a maximum of 100 records. Archive and Restore require confirmation. Restore changes list visibility only; it does not reopen a booking or reserve inventory.

`POST /api/bookings/mine/archive` accepts `{ archived: boolean, confirmAction: true, bookings: [{ id, expectedStatus }] }`. The endpoint is tenant-only and checks ownership, expected status and existing archive state inside a transaction, using the same inventory-first lock order as booking review/cancellation. Mixed selections succeed together or leave all records unchanged.

`bookings.tenant_archived_at` is personal visibility state. Archiving does not change booking status, `updated_at`, inventory, leases, payments, receipts or the owner's list. Financial work is checked on reads as well as writes: an archived record that later needs payment/refund review reappears in Active until resolved. Restore is still permitted for such a record through the API.

Permanent deletion retains its existing narrow rules: only cancelled/declined requests without a reservation fee agreement, linked lease or any payment record. Completed/expired bookings and financial history cannot be permanently deleted through this feature.

Run `npm run db:migrate` before starting the updated backend on another environment. The additive migration is `20261116-tenant-booking-archive.sql`; existing records start unarchived. Restart a running backend to load the new route.

Verification:

- `node --test --test-timeout=120000 tests/integration/reservation-payments.integration.test.js`
- Frontend specs: `tenant-bookings.component.spec.ts` and `tenant-booking-archive.spec.ts`
- `node tests/browser/responsive-layout.cjs --tenant-booking-archive-only`
- `node tests/browser/responsive-layout.cjs --tenant-bookings-only --phones-only`

Browser scenarios use mocked records. Integration tests create and remove their own fixture schema.

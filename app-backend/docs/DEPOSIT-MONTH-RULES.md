# Required deposit rules

Room and lease forms use **Required Deposit (Months)**: **None**, **1 Month**, or **2 Months**. New room rules default to None. A manual lease starts with the selected room's rule; the owner can choose another rule for that agreement.

For monthly rent of ₱2,000, one month of required deposit is ₱2,000 and the estimated upfront total is ₱4,000. The total is one month of rent plus the required deposit. Browsing, room details, booking requests, booking details, lease details and invitations display the estimate. It does not collect money or mark a deposit paid. Rent due scheduling remains separate.

## Data and validation

- Apply `npm run db:migrate` before running the updated API. New installations also have these columns in `database/schema.sql`.
- Rooms and bookings store `deposit_months` (0, 1 or 2). The existing amount columns remain calculated snapshots for compatibility and historical agreements.
- Room and lease APIs calculate amounts from rent on the server, with currency limits and centavo precision. A tenant cannot choose the amount in a booking request.
- Booking creation snapshots the locked room's requirement. Later room edits do not rewrite bookings or leases. Lease edits update that agreement only and require the existing versioned save confirmation.
- Historical amounts equal to one or two months are migrated to the corresponding rule. Nonstandard amounts remain unchanged and display as **Previous agreement**. An owner can keep that agreement or explicitly replace it with a month rule.
- Existing payment receipts and financial reports retain their actual recorded amounts. Editing a deposit requirement never creates a payment. Actual deposits use the separate [one-time receipt and owner cash-recording flow](DEPOSIT-PAYMENTS.md).

## Verification

Unit tests cover month validation, centavo calculations, limits and legacy agreements. Isolated PostgreSQL tests cover room edits, booking snapshots, invitation data, versioned lease edits and repeatable migration backfills. Browser checks cover the responsive room and lease forms.

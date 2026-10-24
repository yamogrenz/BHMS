# Owner booking actions and lease-only termination

For an existing database, run `migrations/booking-termination.sql` using your normal PostgreSQL migration tool, then restart the backend. New databases created from `schema.sql` already support the status. No existing records are deleted by the migration.

- Pending: owners can confirm or reject; **Cancel request** is available only to the tenant.
- Confirmed or checked in: view details and message the tenant. No cancellation or termination actions are available in Bookings, its menus, details, or bulk toolbar. Open **Leases** and use **End lease** instead.
- Cancelled or declined: **Delete booking** (or **Delete selected**), only when no leases or payments reference the record. Linked history is protected; a blocked selection deletes nothing.
- Completed: view-only history.

`POST /api/bookings/owner-cancellations` is retired and rejects owner requests with HTTP 409, directing older clients to Leases without accessing the database. The existing lease confirmation submits to `POST /api/leases/:id/end`, marking the lease `ended` and its booking `completed` atomically, with ownership and lifecycle checks.

Room capacity itself is never edited. Availability is recalculated from remaining active leases and each booking's occupant count. Ending a lease preserves booking, lease, and payment history, and records its confirmed actual end date. This operation does not issue refunds, charge wallets, or cancel payment-provider checkout sessions. Resolve outstanding payments with the tenant.

Terminated leases remain visible in both dashboards. They cannot be edited, deleted or reactivated through the ended-lease workflow. Direct owner status-only cancellation and legacy unconfirmed DELETE calls are blocked so older clients cannot bypass history preservation.

`POST /api/bookings/owner-deletions` requires `confirmAction: true` and up to 100 unique `{id, expectedStatus}` records, restricted to `rejected` and `cancelled`. It checks ownership and links under locks and deletes only the booking rows in one transaction. There is no cascading deletion. No new migration is needed for this endpoint.

Checkboxes support pending-request approval/decline and declined/cancelled deletion only. Confirmed, checked-in, and completed records cannot be selected for booking bulk actions. Mixed selections show separate buttons with the eligible count for each action. Select-all applies only to the current filtered results (up to 100 at a time); confirmations operate on a frozen snapshot. `POST /api/bookings/owner-reviews` reviews pending selections atomically, checks available room slots on approval, and creates leases in the same transaction.

Owner sidebar badges count unseen pending bookings, pending visits, and tenant-submitted manual payments awaiting verification. Gateway checkouts do not require owner verification and are excluded. Visiting a tab acknowledges its current items, including data arriving after initial navigation. The badge stays clear across polls and browser refreshes; new items after leaving are counted again. Acknowledgements are stored per account in this browser and do not approve, pay, cancel or delete any records. Messages have a separate sidebar acknowledgement for owners and tenants; opening Messages clears its badge without sending read receipts for every conversation. Actual conversation unread counts and message shortcuts remain unchanged.

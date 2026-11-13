# Owner record activity and notification history

Newly received bookings, visit requests, tenant payments and leases have a subtle blue highlight and a `● New` badge in desktop tables and mobile cards. This is separate from the booking/payment/lease status, selection, message read receipts and sidebar counters.

- Visiting a tab still clears its sidebar counter, but does not clear the record's New marker or remove notifications.
- Opening a record or its notification marks related notifications read. History remains in the bell, under Earlier.
- Opening the bell alone does not mark anything read. All / Unread filters and Mark all as read provide explicit control.
- Five-second visible-tab polling detects incoming records. Locked snapshots prevent duplicates from repeated responses or concurrent devices. Rent payments use owner-reviewed receipts; gateway processing is removed.
- The first successful load establishes a baseline: historical records are not all labeled new. Subsequent records, including arrivals between visits, are detected against saved IDs.
- Owner-entered lease booking mirrors (`LS-` references), owner/admin payment entries and sandbox gateway payments do not generate incoming booking/payment alerts. The lease itself can generate a lease notification.

History and read state are stored per recipient in PostgreSQL (`account_notifications` and `notification_snapshots`), with the latest 100 returned to the bell. Reading alerts synchronizes across devices and browsers. The old per-account localStorage cache remains a fallback while the API is unavailable; rent-due reminders remain derived from current billing data.

`GET /api/notifications` reconciles the authenticated account's records under a database lock. `POST /api/notifications/read` updates up to 100 alert IDs belonging to that account. Owner alerts come from tenant requests; tenant alerts come from owner decisions, lease changes and repair updates. Admin alerts cover new registrations and pending properties. Changes entirely between polls may produce one final-state alert; payment and maintenance audit tables preserve their detailed events.

Historical notifications can outlive deleted records. Clicking one still opens its relevant tab; no deleted record is recreated. Old tenant rent reminders also remain as history, but cannot initiate a stale or duplicate checkout.

Verification: frontend tests cover persistence, account isolation, read actions and refresh behavior. `node tests/browser/responsive-layout.cjs --record-activity-only` checks the actual built dashboard and notification panel at desktop, reduced desktop, phone and landscape sizes using mock APIs only.

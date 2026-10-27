# Owner record activity and notification history

Newly received bookings, visit requests, tenant payments and leases have a subtle blue highlight and a `● New` badge in desktop tables and mobile cards. This is separate from the booking/payment/lease status, selection, message read receipts and sidebar counters.

- Visiting a tab still clears its sidebar counter, but does not clear the record's New marker or remove notifications.
- Opening a record or its notification marks related notifications read. History remains in the bell, under Earlier.
- Opening the bell alone does not mark anything read. All / Unread filters and Mark all as read provide explicit control.
- The existing five-second polling detects incoming records. Repeated responses, temporarily missing records and numeric/string ID differences do not create duplicates. A real gateway pending-to-paid transition can create a separate verified-payment notification.
- The first successful load establishes a baseline: historical records are not all labeled new. Subsequent records, including arrivals between visits, are detected against saved IDs.
- Owner-entered lease booking mirrors (`LS-` references), owner/admin payment entries and sandbox gateway payments do not generate incoming booking/payment alerts. The lease itself can generate a lease notification.

History and read state are stored per role/account in this browser's localStorage (`bhms:<role>:<id>:activity-v1`), with the latest 100 notifications retained. They survive refresh, tab changes and signing back into the same account. They are not synchronized between devices/browsers; clearing site data clears this history. If storage is blocked, the current session still works in memory. No database records are modified by reading notifications.

Historical notifications can outlive deleted records. Clicking one still opens its relevant tab; no deleted record is recreated. Old tenant rent reminders also remain as history, but cannot initiate a stale or duplicate checkout.

Verification: frontend tests cover persistence, account isolation, read actions and refresh behavior. `node tests/browser/responsive-layout.cjs --record-activity-only` checks the actual built dashboard and notification panel at desktop, reduced desktop, phone and landscape sizes using mock APIs only.

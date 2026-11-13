# Customer support

Tenants and owners can open **Support** in their dashboard, submit one concern per request,
and exchange messages with administrators. Maintenance remains the channel for repairs sent
to a property owner. All active administrators share the support inbox.

- Categories: Account, Payments, Booking / Lease, Property, Technical issue, Other.
- Optional links are selected from the requester's own bookings, payments, leases, or owned properties.
- Up to three JPG/PNG/WebP screenshots per message, each up to 2 MB. Images are decoded,
  normalized and stored inside authenticated message records, not in public uploads.
- Each request has a `SUP-000001` style reference and Open / In progress / Resolved status.
- Admins can change status. The requester can reopen a resolved ticket. Replies require an open ticket.
- Private admin notes and their attachments are excluded from requester responses, previews,
  unread counts and notifications. Only public replies trigger notifications.
- Sidebar counters count requests with unread public messages. Opening a conversation acknowledges
  only the messages fetched, so a newer concurrent reply remains unread.
- Requests, replies and status commands use client UUIDs for retry deduplication. Status updates
  also require the current version to prevent stale changes by multiple admins.
- In-app bell notifications are created transactionally for other participants, never the actor.
- Visible pages refresh every five seconds and on reconnect/focus. Email delivery is not part of
  support; existing email configuration is unchanged.

For an existing installation run `npm run db:migrate-support`, or apply dated migrations with
`npm run db:migrate`. Fresh `npm run db:setup` installations include the dated migration.
Restart the backend after deployment. Endpoints are under `/api/support`; all require an active
tenant, owner, or admin account. Requests are scoped on the server, including attachment access.

Validation: `node --test tests/integration/support.integration.test.js` uses isolated temporary
PostgreSQL tables and does not create test support requests in the application database.

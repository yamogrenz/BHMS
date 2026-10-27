# Full room browsing and availability emails

Full rooms remain visible for future discovery (including occupied listings with zero remaining slots). Cards are 60% opaque with grayscale photos; hover/keyboard focus increases legibility. Visits are hidden, booking is disabled and labelled **Fully Booked**, and tenants can choose **Notify me when available** or **Leave waitlist**. Details and room photos remain viewable. The visit API also rejects new requests for full rooms.

## Enable on an existing installation

1. From `app-backend`, run `node scripts/database/migrate-room-waitlist.js`. This only adds the waitlist table and index; it does not change existing rooms, bookings, leases or payments. New installations include it in database setup.
2. Configure the existing `APP_PUBLIC_URL`, `RESEND_API_KEY` and `INVITATION_EMAIL_FROM` settings. Use a verified Resend sender and HTTPS for the public URL in production. No new provider or credentials are required.
3. Restart the backend and refresh the browse page. Automated tests use mocked delivery only.

The default `resend.dev` sender can only deliver test messages to the Resend account's own email address. It cannot send availability alerts to other tenant addresses. Add and verify a domain in Resend, then set `INVITATION_EMAIL_FROM` to an address on that verified domain. Never change subscriber addresses to bypass this restriction. See [Resend's test-sender explanation](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

## Behaviour

- Authenticated, active tenants explicitly subscribe to one room; the email address comes from their account, never the request body. Membership persists across browsers and sessions. Repeated joins do not create duplicates. Only the subscriber can leave.
- The backend worker checks immediately on startup, is awakened after committed lease endings/edits, invitation cancellations and room updates, and also polls every five seconds as a fallback. Work is bounded and does not overlap within a process. All waiting tenants are eligible for one email after a room has an open slot, an approved property and an available booking status. Inactive accounts, full rooms, maintenance rooms and suspended properties do not generate mail.
- Capacity uses the same active/invited-lease occupancy calculation as room cards. Ending/cancelling a real occupying lease or booking can release a slot. Cancelling a **pending** request does not release an occupied slot and must not produce a false alert. Dates alone do not end leases; existing lease lifecycle rules still apply.
- Successful delivery consumes the one-time subscription. It is not a reservation, queue position or guarantee of a room. Tenants can subscribe again after the room fills again.
- Unsubscribing stops pending delivery; an email already being sent cannot be recalled. A delivery failure remains queued and is retried after ten minutes. Missing configuration does not produce a fake successful subscription. Existing subscriptions remain stored until delivery is configured again.
- Delivery diagnostics record `last_attempt_at`, a safe `last_error_code`, and the accepted provider ID. `test_sender_restricted` means Resend rejected the test sender for these recipients; it is not an application capacity error. Raw provider responses, recipient addresses and credentials are never logged. Provider acceptance is not a guarantee of inbox delivery.
- After fixing sender configuration and restarting the server, `node scripts/jobs/retry-room-waitlist.js --retry-now` retries existing opted-in subscribers without waiting for backoff. Each subscriber is attempted at most once per batch. This does not bypass room availability, account eligibility, consent or row locking, and never creates subscriptions.
- Workers use PostgreSQL row locking (`SKIP LOCKED`) to avoid concurrent sends and a stable Resend idempotency key for retries. Provider success followed by database acknowledgement failure is retried with that key; Resend's idempotency retention window applies, so email cannot be guaranteed exactly-once across a prolonged outage.
- Waitlists never change booking, rent, payment, lease or notification-bell records. Email is private per recipient; other subscribers are not exposed.

## API

- `GET /api/rooms/waitlist/mine`: current tenant's waiting room IDs.
- `POST /api/rooms/:id/waitlist`, body `{ "consent": true }`: join a full listed room. Tenant ID and email fields are ignored. Requires configured delivery, active tenant account, approved property and zero remaining slots.
- `DELETE /api/rooms/:id/waitlist`: leave only that tenant's subscription.

Checks: `node --test tests/unit/room-waitlist-mail.test.js tests/integration/room-waitlist.integration.test.js tests/unit/full-room-visits.test.js`. The PostgreSQL integration test uses connection-local TEMP tables and mocked delivery, never public application records or real emails.

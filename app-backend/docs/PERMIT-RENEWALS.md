# Annual Mayor's Permit renewal

KALIrent treats each permit as expiring on **December 31 of its permit year**, through the end of that date in Asia/Manila. January 1 begins the next permit year. This is the platform's configured document policy; any government extension should be verified outside KALIrent rather than changing the stored annual date.

## Owner and admin flow

Open **Properties → property details → Permit renewal**. Owners upload 1–5 JPG, PNG or WebP document photos (up to 5 MB each), and enter the permit year, issue date, permit number, plate number and classification. The expiry date is computed automatically. The owner can submit a current-year permit or renew for next year while the current permit remains verified.

Admins inspect the submitted details and photos, check the document-verification acknowledgement, then verify the permit or request a correction with a reason. Approval is transactional, checks the property revision, retains the previous documents and records the reviewer and decision. Concurrent or repeated decisions cannot overwrite a completed review. Owners cannot verify their own documents or replace accepted permit photos through the ordinary property editor.

Property cards display permit status separately from property approval. Admins can filter properties by expired, expiring, verification needed or renewal under review. Permit documents and historical copies are private to the property owner and administrators.

Owner property cards prioritize a full-width permit upload action when verification or renewal is needed. It opens the property detail card directly to the upload form. Inside owner/admin details, permit compliance appears before photos and other information. Pending submissions show their review state; valid permits collapse to a compact expiry summary with a Manage control. Private documents and house rules remain available in separate expandable sections.

## Expiry and existing agreements

Expired or unverified permits hide a property from public discovery and block new bookings, booking acceptance, visit requests/approvals, new manual tenancies and tenancy reactivation. The checks run on the server, including stale clients and direct API calls. Saved-room references remain stored, but the room is hidden until eligible again. Availability waitlists do not solicit bookings for expired properties.

Existing leases, accepted bookings, rent and deposit payments, maintenance, messages and their history are retained and remain accessible. No booking or payment is automatically deleted, cancelled or refunded. Owners/admins should review upcoming paid reservations individually. Reservation-payment verification treats a property without a current permit as unavailable and requires a full refund instead of creating a new lease.

A current-year renewal restores permit eligibility after verification. A property manually suspended for another reason stays suspended. Early verification of next year's permit retains the current verified year so access continues across December 31/January 1 without trusting a future permit as the only current document.

## Reminders and operation

The API starts a permit worker and repeats its scan hourly. Owners and active administrators receive one in-app notification at the 30-, 14- and 7-day stages, plus an expired/verification-needed notice. Missed stages resume at the most urgent applicable stage, avoiding a backlog of old reminders. Persistent event keys prevent duplicates across restarts and multiple API instances.

Server eligibility checks use the Manila calendar year immediately, independently of worker timing. Property timestamps are refreshed on renewal submission/decision and reminder transitions so existing dashboard polling updates the badges and review queue.

Apply migrations with `npm run db:migrate` and restart all API instances. The migration retains original permit metadata/documents before normalizing expiry dates. Previously approved properties with a documented current or past permit receive a verified year; missing or future-only legacy documents require review. Keep the API running for reminder delivery.

The permit release was initially applied separately with `node scripts/database/migrate-permit-renewals.js` while an older listing-photo migration checksum mismatch was investigated. On November 12, 2026, the mismatch was traced to CRLF line endings: restoring the original LF bytes exactly matched the recorded checksum. The original ledger entries were preserved, and the standard migration runner now succeeds. See [migration repair](MIGRATION-LINE-ENDINGS.md).

The workflow does not renew a government permit, verify authenticity through an external government service, send email/SMS, close a physical business, initiate money transfers or grant a legal extension.

Verification: `tests/integration/permit-renewals.integration.test.js`, the frontend permit-renewal tests, and `node tests/browser/responsive-layout.cjs --permit-renewals-only`.

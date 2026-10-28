# Maintenance requests

Tenants and owners have a **Maintenance** dashboard tab. Reporting a repair does not change room capacity, booking approvals, lease status or rent payments.

## Tenant workflow

Choose **New request**, select a room from a current active lease, and enter a title, category, priority and description. The backend derives the tenant, room and receiving owner from the account and selected lease; the browser cannot select another recipient.

Optionally attach up to **three JPG, PNG or WebP issue photos, 2 MB each**. Preview or remove them before sending. Tenants and the property's current owner can enlarge attached photos in request details, with arrow controls for multiple images. A photo-only draft also requires discard confirmation. Failed submissions retain photos for retry.

Attachments are stored in `maintenance_request_photos` and returned only by the authorized details endpoint, never in public uploads. Polling lists include `photo_count` without image bytes. Server validation checks encoded size, image type and file signatures. Attachments, request and audit event are saved together; changing attachments under a reused submission ID returns a conflict. There is no manual Refresh button; the tab still updates automatically.

The lease must have started and must not have expired, using the Philippines calendar date. Future, ended and unclaimed tenancies cannot submit requests. Tenants can view their owner's response and the full history, including after the lease ends. They can cancel a pending request; cancellation preserves history. Requests already in progress cannot be cancelled by the tenant.

## Owner workflow

Owners see only requests for properties they currently own. Open a record and choose an action:

| Current state                 | Owner actions                                                 |
| ----------------------------- | ------------------------------------------------------------- |
| Pending                       | Add a response, start work, resolve, or decline with a reason |
| In progress                   | Add a response or resolve                                     |
| Resolved, declined, cancelled | View details and history                                      |

Declining requires an explanation of at least five characters. Save is disabled until there is a change and requires review confirmation. Unsaved drafts have keep-editing/discard protection.

Lists refresh every five seconds while visible without replacing a typed response in an open detail card. When another session updates a request, load its latest version before saving. Discarding a typed response to reload requires confirmation.

## History and access

`maintenance_requests` stores the issue, lease/room/tenant references, original receiving owner, state and version. `maintenance_request_events` stores submissions, responses and status actions with the authenticated actor. There is no maintenance deletion endpoint. Foreign keys preserve history when deleting linked leases, rooms, properties or accounts. Ending a lease remains available.

After a property ownership transfer, the new owner has access and the old owner loses access. Original recipients and historical actors remain recorded. Tenant access remains scoped to their own requests.

New incoming tenant requests appear in the owner's notification bell, Maintenance sidebar counter and highlighted records. Notification history is scoped to the signed-in account in browser storage, matching the other dashboard tabs. The first successful load establishes history; later arrivals are marked New. Visiting Maintenance clears its sidebar counter, while opening a request or marking its alert read clears the bell's unread state and record highlight. Owner repair updates and tenant self-actions do not create self-notifications. No maintenance emails are sent. Success messages use the existing bottom-right style and disappear after ten seconds.

## API

All endpoints require a bearer token and active tenant or owner account. Guests and administrators cannot access maintenance records.

- `GET /api/maintenance`: scoped list, prioritizing pending requests and high priority.
- `GET /api/maintenance/options`: tenant's currently eligible leased rooms.
- `GET /api/maintenance/:id`: scoped detail and chronological history.
- `POST /api/maintenance`: `{ leaseId, clientRequestId, title, description, category, priority, photos?: string[] }`, with photos encoded as supported image data URLs.
- `PATCH /api/maintenance/:id`: `{ status, note, expectedVersion }`.

`clientRequestId` is a UUID v4 retained across retries. Identical retries return the existing request without another event. Different content under the same ID returns a conflict. Titles accept 3–120 characters, descriptions 10–2,000, and owner notes at most 1,000.

Updates lock the request and property and compare `expectedVersion`. Request changes and history commit together. Stale actions return 409. The browser cannot supply tenant/owner identity, rewrite issue details, or bypass allowed status transitions.

## Setup and verification

For existing installations run `npm run db:migrate-maintenance`; new database setup includes this migration. Restart the backend after deploying its routes.

Unit tests mock the database. `tests/integration/maintenance.integration.test.js` verifies actual SQL, migration replay, access and atomic history using connection-local PostgreSQL temporary tables. Frontend tests cover submission, owner review, cancellation, drafts, conflicts, toast expiry and safe text rendering.

After building the frontend, run `npm run test:browser -- --maintenance-only` for desktop/mobile checks. Add `--phones-only` for portrait and landscape phones. Browser tests use mock APIs and create no real maintenance requests.

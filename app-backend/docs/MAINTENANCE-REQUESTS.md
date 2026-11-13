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
| Resolved, declined, cancelled | View details/history or permanently delete after confirmation |

Declining requires an explanation of at least five characters. Save is disabled until there is a change and requires review confirmation. Unsaved drafts have keep-editing/discard protection.

Lists refresh every five seconds while visible without replacing a typed response in an open detail card. When another session updates a request, load its latest version before saving. Discarding a typed response to reload requires confirmation.

## History and access

`maintenance_requests` stores the issue, lease/room/tenant references, original receiving owner, state and version. `maintenance_request_events` stores submissions, responses and status actions with the authenticated actor. The requesting tenant and current property owner can delete cancelled, declined and resolved requests after explicit confirmation. Deletion removes those requests, their photos and update history from both dashboards in one transaction. It does not delete their leases, rooms, properties, tenants or payments. Pending and in-progress requests cannot be deleted, including through direct API calls. An unexpected downstream link blocks the deletion and rolls back all dependent deletions. Foreign keys otherwise preserve history when deleting linked leases, rooms, properties or accounts. Ending a lease remains available.

Both dashboards provide record checkboxes and a **Delete selected** action in the top-right toolbar, visible only while at least one eligible request is checked. Each finished record also has a **Delete** action for deleting it individually with confirmation. Select all includes up to 100 eligible requests matching the current filters; active requests have disabled checkboxes and no Delete action. Changing filters clears selection. The confirmation lists the selected requests and defaults focus to **Keep requests**. A stale, active or inaccessible request stops the whole batch so nothing is partially deleted.

After a property ownership transfer, the new owner has access and the old owner loses access. Original recipients and historical actors remain recorded. Tenant access remains scoped to their own requests.

New incoming tenant requests appear in the owner's notification bell, Maintenance sidebar counter and highlighted records. Notification history is scoped to the signed-in account in PostgreSQL, matching the other dashboard tabs. The first successful load establishes history; later arrivals are marked New. Visiting Maintenance clears its sidebar counter, while opening a request or marking its alert read clears the bell's unread state and record highlight. Owner repair updates and tenant self-actions do not create self-notifications. No maintenance emails are sent. Success messages use the existing bottom-right style and disappear after ten seconds.

## API

All endpoints require a bearer token and active tenant or owner account. Guests and administrators cannot access maintenance records.

- `GET /api/maintenance`: scoped list, prioritizing pending requests and high priority.
- `GET /api/maintenance/options`: tenant's currently eligible leased rooms.
- `GET /api/maintenance/:id`: scoped detail and chronological history.
- `POST /api/maintenance`: `{ leaseId, clientRequestId, title, description, category, priority, photos?: string[] }`, with photos encoded as supported image data URLs.
- `PATCH /api/maintenance/:id`: `{ status, note, expectedVersion, scheduledAt?: string | null }`.
- `DELETE /api/maintenance/bulk`: requesting tenant or current owner, `{ confirmDeletion: true, records: [{ id, expectedVersion, expectedStatus }] }`. Accepts 1–100 distinct finished requests and returns `{ deletedIds }`. Locks requests and properties in ID order and validates access, current status and version before deleting anything. Stale/active records return 409; inaccessible records return 404. Any failure rolls back the entire batch.
- `DELETE /api/maintenance/:id`: requesting tenant or current owner, `{ confirmDeletion: true, expectedVersion, expectedStatus }`; only `resolved`, `declined` and `cancelled` are eligible. Returns `{ deletedId }`. Locks the request and property, rechecks current access and the reviewed version/status, and commits dependent deletions atomically. Stale/active records return 409. No migration is required.

`clientRequestId` is a UUID v4 retained across retries. Identical retries return the existing request without another event. Different content under the same ID returns a conflict. Titles accept 3–120 characters, descriptions 10–2,000, and owner notes at most 1,000.

Updates lock the request and property and compare `expectedVersion`. Request changes and history commit together. Stale actions return 409. The browser cannot supply tenant/owner identity, rewrite issue details, or bypass allowed status transitions.

## Setup and verification

For existing installations run `npm run db:migrate-maintenance`; new database setup includes this migration. Restart the backend after deploying its routes.

Unit tests mock the database. `tests/integration/maintenance.integration.test.js` verifies actual SQL, migration replay, access and atomic history using connection-local PostgreSQL temporary tables. Frontend tests cover submission, owner review, cancellation, drafts, conflicts, toast expiry and safe text rendering.

After building the frontend, run `npm run test:browser -- --maintenance-only` for desktop/mobile checks. Add `--phones-only` for portrait and landscape phones. Browser tests use mock APIs and create no real maintenance requests.

Owner repair schedules use an ISO timestamp (or null to clear). Schedule-only changes increment the version and are recorded in history. Tenant updates appear in the notification bell. Apply dated release migrations with `npm run db:migrate`.

# Tenant visit request bulk actions

The tenant Visit requests card now has a fixed title/actions row, desktop and mobile selection controls, and counts for each eligible action. Approved visits cannot be selected. Changing filters clears selection; select-all selects up to 100 eligible visible requests.

The **Actions** column and mobile card footers provide the permitted single-record Cancel/Delete action. Click the record or its room label to open details; there is no separate View details button. Single-record actions use the same confirmations and protected endpoints as bulk actions, without changing other checkbox selections. Full details show the property, owner contact, schedule and complete message in a compact card with fixed footer controls. The × button closes details; there is no footer Close button. Message owner is right aligned and opens a conversation with `owner_id` returned by the visit API, never a guessed recipient. It is disabled if that ID is unavailable. Long content scrolls within the card; confirmations appear above it while it is inactive. Both the row-action and shared owner/tenant details components load on demand.

- **Cancel selected:** requires confirmation and changes only the signed-in tenant's selected pending requests to `cancelled`. Their history stays available to both parties.
- **Delete selected:** requires confirmation and permanently removes only the signed-in tenant's selected declined/cancelled visit records. These are shared visit records, so they also disappear from the owner's visit list. No room, booking, lease or payment is deleted.
- Owner approval/deletion endpoints and permissions are unchanged. Tenants cannot approve or decline visits or use owner bulk endpoints.

New authenticated, tenant-only endpoints:

| Endpoint | Body | Database restriction |
| --- | --- | --- |
| `POST /api/visits/mine/cancel` | `{ "ids": [1], "confirmAction": true }` | Own pending requests only |
| `DELETE /api/visits/mine/bulk` | `{ "ids": [1], "confirmAction": true }` | Own declined/cancelled requests only |
| `PATCH /api/visits/mine/:id` | `{ "preferredVisitDate": "YYYY-MM-DD", "preferredVisitTime": "HH:mm", "message": "...", "expected": { "preferredVisitDate": "...", "preferredVisitTime": "...", "message": "..." } }` | Own pending requests with unchanged original values only |

In pending tenant visit details, **Edit request** appears beside **Cancel request**. The responsive editor prefills the saved date, time and optional message (up to 1,000 characters). It cannot change the room, property, tenant or status. Save updates the details and list; Discard or Escape returns to details without saving. A concurrent edit, approval or cancellation returns 409 instead of overwriting newer data; the draft stays visible and saving is disabled until the refreshed request is reopened. Other statuses and owner details never show Edit request. List and edit responses serialize the preferred calendar date as `YYYY-MM-DD` so UTC conversion cannot shift the edit date by a day.

Both endpoints reject unconfirmed, invalid or oversized selections before accessing the database. Ownership and current status are checked in the atomic update/delete, not trusted from the browser. Partial results return only the affected rows; no eligible rows returns 409. The UI reports actual affected counts, preserves retryable errors and ignores old-session responses.

No migration is required: `visit_requests.status` already supports `cancelled`. Restart a backend running with `npm start` to load the new routes.

Room photos: visit list responses include `room_image_urls` (up to five room images, newest first, scoped to the requested room). Tenant rows and mobile cards show a compact thumbnail; tenant and owner full details show the same reusable gallery as booking details, with previous/next controls, photo selectors and a missing-image fallback. Images and gallery code load on demand. Restart the backend for the new response field; no photo migration or re-upload is needed.

Click the main details photo or its **View larger** control to open a larger native modal viewer above the details card. It retains the selected photo, supports photo navigation and Left/Right arrow keys, and closes with X, Escape or the backdrop. Focus returns to the photo and the original details stay open. The viewer fits desktop and mobile viewports; no additional API changes are needed.

Tests: `node --test tests/unit/visits-status.test.js`, frontend `tenant-visit-actions.spec.ts`, and `node tests/browser/responsive-layout.cjs --tenant-visit-actions-only` (built frontend, Edge, mock APIs; no real visit records changed).

# Tenant visit request bulk actions

The tenant Visit requests card now has a fixed title/actions row, desktop and mobile selection controls, and counts for each eligible action. Approved visits cannot be selected. Changing filters clears selection; select-all selects up to 100 eligible visible requests.

- **Cancel selected:** requires confirmation and changes only the signed-in tenant's selected pending requests to `cancelled`. Their history stays available to both parties.
- **Delete selected:** requires confirmation and permanently removes only the signed-in tenant's selected declined/cancelled visit records. These are shared visit records, so they also disappear from the owner's visit list. No room, booking, lease or payment is deleted.
- Owner approval/deletion endpoints and permissions are unchanged. Tenants cannot approve or decline visits or use owner bulk endpoints.

New authenticated, tenant-only endpoints:

| Endpoint | Body | Database restriction |
| --- | --- | --- |
| `POST /api/visits/mine/cancel` | `{ "ids": [1], "confirmAction": true }` | Own pending requests only |
| `DELETE /api/visits/mine/bulk` | `{ "ids": [1], "confirmAction": true }` | Own declined/cancelled requests only |

Both endpoints reject unconfirmed, invalid or oversized selections before accessing the database. Ownership and current status are checked in the atomic update/delete, not trusted from the browser. Partial results return only the affected rows; no eligible rows returns 409. The UI reports actual affected counts, preserves retryable errors and ignores old-session responses.

No migration is required: `visit_requests.status` already supports `cancelled`. Restart a backend running with `npm start` to load the new routes.

Tests: `node --test tests/visits-status.test.js`, frontend `tenant-visit-actions.spec.ts`, and `node tests/responsive-layout.cjs --tenant-visit-actions-only` (built frontend, Edge, mock APIs; no real visit records changed).

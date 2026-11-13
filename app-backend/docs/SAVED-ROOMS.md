# Tenant saved rooms

Tenants can save or remove a room from its browse card or full details. The tenant
dashboard's **Saved rooms** sidebar tab shows saved, publicly listed rooms and
reuses the existing photos, filters, visit and booking flows. Saving never reserves
capacity. Full rooms can be saved and remain non-bookable.

Bookmarks are stored per authenticated tenant in `tenant_saved_rooms`, with a
unique `(tenant_id, room_id)` key. The server takes the tenant ID from the active
session, never from request data. Owner and administrator accounts cannot use the
bookmark endpoints. Deleting a room or account cascades only its bookmarks;
bookmarks do not block those deletions. Private property records are not exposed
through saved rooms. Existing browser-global bookmarks are not imported because
their tenant ownership cannot be verified.

Apply `database/migrations/20261110-tenant-saved-rooms.sql` with `npm run db:migrate`
before starting the updated backend. Fresh database setup also applies it.

Endpoints:

- `GET /api/rooms/saved` — the current tenant's saved room IDs.
- `PUT /api/rooms/:id/saved` — save a listed room; repeated saves are idempotent.
- `DELETE /api/rooms/:id/saved` — remove the current tenant's bookmark.

Validation:

- `node --test tests/integration/saved-rooms.integration.test.js` (temporary tables).
- Frontend `tenant-browse.component.spec.ts` and `saved-rooms.service.spec.ts`.
- `node tests/browser/responsive-layout.cjs --saved-rooms-only` (mock APIs).

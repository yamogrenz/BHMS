# Tenant property discovery

In **Browse rooms**, tenants can switch between **Rooms** (default) and **Properties**. Saved rooms in the dashboard remain a separate room-only view.

Properties support name/location search, barangay, room type and monthly budget filters. The cards show public property photos, listed room counts, available slots and the monthly rate range. Properties without listed rooms have an explicit empty state.

Selecting a property opens its details within Browse rooms: a public photo gallery with a larger viewer, description, facilities, rules and the property's listed rooms. Room grouping uses `boarding_house_id`, so identical property names never combine rooms. Room type/budget preferences also apply to the room list; returning to All properties preserves the filters.

Selecting a room opens the existing room details, including save/remove, message owner, visit, booking and waitlist actions. Full rooms remain visible and cannot be booked. Availability updates automatically and saving never reserves a slot.

**Message owner** opens a compact composer within Browse rooms (a bottom sheet on small screens). It preselects the owner and includes the property or room context in the message. Opening or cancelling the form does not create a conversation. Sending reuses the existing owner conversation and keeps the tenant on Browse rooms; **Open conversation** explicitly navigates to Messages. Filters, property selection and the underlying room details remain in place. Closing an unsent draft asks whether to discard it. Send retries reuse the same client message ID for the same draft to prevent duplicate messages.

The authenticated `GET /api/messages/contacts/:id` lookup returns only an eligible active recipient's ID, name, role and profile image. It excludes administrators, inactive accounts, unapproved owners and the current account, using the existing messaging directory rules.

`GET /api/boarding-houses/discover` explicitly selects approved properties and public information. It does not return permits, permit numbers, owner IDs, contact details, identity documents or verification records. Photos come exclusively from `property_images`; there is no fallback to permit photos. No database migration is required.

Verification:

```sh
node --test tests/integration/property-discovery.integration.test.js
node tests/browser/responsive-layout.cjs --property-discovery-only
node --test tests/integration/messaging-inbox.integration.test.js
node tests/browser/responsive-layout.cjs --browse-messages-only
```

Frontend: run the tenant browse, property discovery and saved rooms service specs with `npm test -- --watch=false --include=src/app/components/tenant-browse/tenant-browse.component.spec.ts --include=src/app/components/tenant-browse/property-discovery.component.spec.ts --include=src/app/components/tenant-browse/saved-rooms.service.spec.ts` from app-ui. Build app-ui before running the browser scenario.

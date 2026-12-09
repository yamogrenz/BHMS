# Historical property permit records

Owners submit property details and listing photos for admin review. The property stays pending until approved, and owners can add rooms after approval. Public rooms require a room photo and respect the property's availability and the room's visibility.

The property dashboard no longer offers permit uploads or renewal review. Permit dates no longer affect listings, visits, bookings or leases. The API no longer runs the permit reminder job, and the notification feed hides old permit notices.

Existing permit photos, submissions and audit events stay in the database under their existing private access controls. Legacy permit endpoints retain those controls for historical records.

Verification covers the owner and admin approval flow in `tests/integration/permit-renewals.integration.test.js` and `node tests/browser/responsive-layout.cjs --permit-renewals-only`.

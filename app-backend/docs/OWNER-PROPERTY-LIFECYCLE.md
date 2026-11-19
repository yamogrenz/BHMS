# Owner property deletion and deactivation

Owners can permanently delete only properties with no rooms or linked history. The dashboard checks the server before offering Delete. The final DELETE rechecks ownership, expected state and linked records under a parent-row lock, so a concurrent room insertion cannot cause a cascading deletion. Failed checks never enable deletion.

When rooms or history remain, the dialog lists linked counts and offers Manage rooms and Deactivate property. Existing rooms must be removed individually through their protected deletion flow; historical bookings, leases, payments, maintenance, utilities and permit evidence are preserved.

Deactivate/Reactivate is also available in the property menu. Both actions require confirmation. Owner availability uses `owner_deactivated`, independently of admin approval/suspension. Deactivation hides public properties and rooms and blocks new booking, visit and waitlist requests. It does not cancel existing agreements or interrupt accepted reservation payments, refunds or tenancy records. Reactivation requires admin-approved status and a verified current permit where the permit workflow applies. Owners cannot reverse an administrator suspension.

Apply the additive migration before deploying the updated backend:

```sh
npm run db:migrate
```

Migration: `20261115-owner-property-deactivation.sql`. Existing properties default to active owner availability. Applied migration history is unchanged.

Authenticated owner endpoints:

- `GET /api/boarding-houses/owner/:id/deletion-check`
- `POST /api/boarding-houses/owner/:id/availability` with `active`, `expectedStatus`, `expectedOwnerDeactivated`, and `confirmChange: true`
- `DELETE /api/boarding-houses/:id` with `expectedStatus`, `expectedOwnerDeactivated`, and `confirmDeletion: true`

Browser regression scenario: `npm run test:browser -- --only=owner-property-lifecycle`. Database integration tests run against isolated fixtures, including a concurrent room insertion and accepted payment continuation after owner deactivation.

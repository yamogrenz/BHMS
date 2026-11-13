# Tenant lease invitations (Resend)

Owners can create a lease using an unregistered tenant email. The system saves an inactive, unclaimed tenant profile and a `pending_verification` lease, reserves the requested room slots, then sends a Resend invitation after the database transaction commits. Registered active tenants continue to receive an active lease without an invitation.

## Deployment

1. Back up your database and check for duplicate email addresses before migrating:

   ```sql
   SELECT lower(email) AS normalized_email, count(*)
   FROM users
   GROUP BY lower(email)
   HAVING count(*) > 1;
   ```

   Resolve any duplicates manually; the migration does not merge or delete accounts.

2. Apply `database/migrations/tenant-lease-invitations.sql` using your usual PostgreSQL connection and migration tool. With `psql` connected to the intended database:

   ```powershell
   psql -v ON_ERROR_STOP=1 -f database/migrations/tenant-lease-invitations.sql
   ```

   Run this **after** `database/migrations/booking-termination.sql` if that older migration is still needed. The invitation migration updates the lease status constraint and adds invitation metadata without deleting existing records. New installations using `npm run db:setup` include it automatically; running `database/schema.sql` alone is not sufficient.

3. Add the following settings to the backend `.env` locally, using `docs/examples/invitation-email.env.example` as a reference:

   ```dotenv
   RESEND_API_KEY=your_resend_api_key
   INVITATION_EMAIL_FROM=BHMS <leases@your-verified-domain.example>
   APP_PUBLIC_URL=https://your-frontend.example
   ```

   Use a sending address on a domain you own and have verified with Resend. See [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction). Keep the API key only on the backend; never put it in Angular configuration, commit it, or paste it into chat.

   `APP_PUBLIC_URL` must be the frontend origin, with no path, query, fragment, or credentials. Production requires HTTPS. Non-production localhost HTTP is supported, for example `http://localhost:4200`; replace the port with the actual frontend port. A localhost invitation will not work on another person's device. Configure production hosting to serve the Angular app at `/auth/claim` on direct navigation.

4. Restart the backend and deploy/build the frontend. Existing database and JWT settings must remain configured. No additional mail package is required; the server uses native `fetch` to call the [Resend email API](https://resend.com/docs/api-reference/emails/send-email).

   For local tenant invitations, set `APP_PUBLIC_URL=http://localhost:4200` and keep Angular running on that port. Changing `.env` requires a backend restart. Emails already sent retain their original URL: for an otherwise valid local invitation sent with port `20775`, change just the port to `4200`, preserving `/auth/claim` and the full `#invitation=...` fragment.

## Owner and tenant workflow

The invitation preview includes up to five recent room photos for each reserved lease. Tenants can browse the gallery and click a photo for a larger view, with arrow-key navigation and Escape to close. Photos come only from that room's image records; permits and account verification documents are excluded. Rooms without photos show a small empty-state message.

New leases and tenant booking requests are for one tenant each. Occupant-count inputs are removed from creation and lease-edit forms; new-record APIs reject counts other than one. Editing rent, dates or notes preserves any historical occupant count. Existing records and room capacity are not reset by this change.

The Add lease room picker excludes full rooms and rooms whose remaining availability is unknown. Its capacity label shows remaining slots, for example `2 / 5 slots available`. Active and unclaimed invited leases both reserve slots. Manual lease creation rechecks inventory after locking the room; shared rooms can take another one-tenant lease while capacity remains. Pending booking requests do not reserve slots or block Add lease, even for the same tenant and move-in/start date. Existing requests are not approved, cancelled, edited or deleted by adding a lease: a separate `LS-` booking is created for the new lease. Accepted bookings without an active/invited lease still reserve their occupant slots for overlapping dates. Later approval of a pending request rechecks capacity under the inventory lock; insufficient capacity leaves it pending. Other tenants can submit requests for the same room while requests are pending. Both booking acceptance and manual Add lease preserve other pending requests; owners/admins may explicitly decline them and tenants may cancel their own requests.

- An unregistered email produces an informational notice, not a registration-blocking error. Non-tenant accounts and existing deactivated accounts cannot be converted into invited tenants.
- Saving creates the temporary tenant, confirmed reservation booking, pending lease and hashed invitation token together. The lease stays pending and cannot collect rent until claimed.
- The emailed link opens a dedicated registration screen with a read-only email address, the pending lease details and property rules. The tenant supplies a name, phone number, password and acceptance before activation. If multiple leases are pending for that email, the screen lists all of them and requires the same reviewed set at submission.
- Claiming activates the same tenant and lease IDs, signs the tenant in and opens My leases. It does not duplicate or replace booking, lease or payment records. Ordinary signup by email alone cannot claim an invitation.
- Pending rows provide **Resend invitation**. Resending rotates the link without recreating the lease. A one-minute per-lease cooldown and per-owner rate limits apply.
- **Cancel invitation** requires a confirmation. It cancels only an unclaimed pending lease and its reservation booking, invalidates its link and releases its reserved slots. It preserves tenant, booking, lease and payment history. Claimed leases must use the normal lease lifecycle instead.

## Delivery and recovery

- Links use 32 random bytes, expire after seven days and are single-use. Only SHA-256 token hashes are stored. Tokens travel in the email URL fragment and in JSON bodies, not URL query parameters. Do not forward invitation links or log request bodies containing tokens/passwords.
- `sent` means Resend accepted the email; it does not guarantee inbox delivery. Delivery/bounce webhooks are not included.
- Missing settings, provider rejection or timeouts do not roll back a saved lease. The UI warns that the lease was saved and offers resend. Correct the settings and resend the existing invitation rather than creating another lease.
- There is no background delivery worker. If the server stops after saving but before sending, the owner can resend. Delivery metadata persistence is best effort after commit.
- Expiring a link does not automatically cancel the reservation or release slots. Resend or explicitly cancel the invitation. Cancellation/claiming/resending recheck state under locks to prevent stale actions.

## Verification

The invitation API and mail tests mock Resend; the browser flow mocks backend data. The PostgreSQL invitation integration test uses connection-local temporary tables and never sends real emails. It verifies migration replay, reservation capacity, token rotation, account claiming, cancellation, history preservation and ended-lease deletion. Run mock-based backend tests with `npm test`, and PostgreSQL tests separately with `npm run test:integration`.

For a live smoke test after configuration, use a mailbox you control: create one pending lease, check the invitation and exact frontend address, claim it, and confirm the same lease becomes active. Do not share the link, password or API key. Implementation tests do not apply the migration to the application tables or prove live email delivery.

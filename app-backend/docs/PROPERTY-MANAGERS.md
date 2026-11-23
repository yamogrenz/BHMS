# Property managers

Property ownership stays on `boarding_houses.owner_id`. A manager receives a
membership for an individual property; accepting an invitation never transfers
ownership or gives access to the owner's personal conversations.

## Owner workflow

1. Open the profile menu and choose **Property team & access**, or open a property's
   action menu and choose **Managers & permissions**.
2. Select the property, choose **Invite manager**, enter the manager's own email,
   choose permissions and optionally set an access expiry.
3. Confirm the invitation. Its email link expires after seven days. A replacement
   invitation invalidates the previous pending invitation for that email/property.
4. Review accepted managers in the same workspace. Permissions can be changed and
   access revoked there. Revoked access requires a new invitation to restore it.

Invitations use the existing encrypted mail outbox and delivery worker. Delivery
requires `RESEND_API_KEY`, an authorized `INVITATION_EMAIL_FROM`, and the correct
HTTPS frontend `APP_PUBLIC_URL` in production. No provider credentials belong in
the frontend.

## Manager signup and acceptance

Public signup creates a property owner application; it has no manager selector.
Managers register through an owner's invitation link using **Create manager account**.
Email links open the dedicated `/manager-invitation` recipient page, including
older `/property-team#invitation=...` links. The page shows the invited email,
property, owner and assigned permissions. Guests can create a manager account or
sign in. If another account is signed in, it offers an explicit sign-out and
account-switch action instead of showing the owner's invitation controls.
The server validates the invitation and matching email at registration and again
when the email code is verified. The application type is set by the server and
cannot be changed by editing the form or its request.

An existing unapproved owner applicant with no properties can sign in using the
invited email, review the invitation, and choose **Verify manager identity**. This
requires a live invitation and an application still in Draft or Changes requested.
Existing approved accounts and legacy manager applications remain supported.

The manager verifies their own email, uploads their own government ID and the
owner's signed authorization, and receives administrator approval. Neither signup
nor identity approval grants property access: the manager must accept the invitation.

The invitation must be accepted by the verified account with the invited email.
Approved managers use **Property team & access** to open their assigned properties.
The workspace labels their relationship as Manager. Manager applicants cannot
create properties under their own account through the property creation endpoint.

Existing records registered under a manager as their actual owner are not silently
transferred. Correct ownership separately after verifying the parties and records.

## Permissions

| Permission | Manager access |
| --- | --- |
| Rooms | View listings; optionally edit descriptions and public visibility |
| Bookings | View requests; optionally accept or decline using the existing reservation and inventory checks |
| Visits | View requests; optionally approve or decline pending requests |
| Maintenance | View requests and attached photos; optionally respond and update repair status |
| Leases | Read summaries only |
| Payments | Read summaries only |
| Messages | Separate property team conversations with tenants linked to that property |

Viewing must be enabled before granting the matching write permission. The default
invitation grants viewing of rooms, bookings, visits and maintenance, plus property
team messages; it does not grant operational changes or financial summaries.

Only the actual owner manages invitations and permissions. Managers cannot edit
room prices/capacity, receiving accounts, verify payments, issue refunds, change
contracts, submit permits, or delete properties through this workspace. Granting
booking acceptance still permits the existing reservation flow to create the
resulting lease under the actual owner.

Tenants can open **Property team messages** from their profile menu. These threads
are separate from direct messages. Each tenant sees only their own threads; owner
and manager identities are shown on messages.

## Access enforcement and history

API checks include the property, actual owner's eligibility, manager's active and
approved account, verified email, membership permissions, expiry and revocation.
Writes recheck membership inside their transaction. Revocation and permission
changes serialize against those writes. Revocation affects subsequent API access;
the visible workspace refreshes periodically while the page is visible.

Invitations, acceptance, permission changes, revocation and operational changes
record the actual actor in immutable property team events. Administrators can
filter these in System logs under Property management. Membership and conversation
history also appears in deletion dependency checks; deactivation remains the
alternative when linked history protects a record.

## Deployment

1. Back up the database and apply the new migration with the migration job's
   privileged credentials: `npm run db:migrate`. For an existing database, do not
   use `db:setup` or change historical migration files.
2. Check runtime grants on the five new property team tables, their sequences and
   the updated `admin_system_log_entries` view. The default privileges in
   [Railway setup](RAILWAY-SETUP.md#5-create-the-restricted-api-user) cover these when
   configured for the same role that runs migrations. The API must not own the
   tables or receive migration/administrator credentials.
3. Deploy the updated backend and frontend together and verify invitation email
   delivery using controlled test accounts.
4. Verify accepting, reducing permissions, revoking, and denied access with a
   different property/account. Confirm the existing owner and tenant workflows.

The migration is additive. Disabling the new routes and UI preserves the data;
do not drop the new history tables as a routine application rollback.

## Validation

The feature has integration coverage for ownership, email binding, invitation
expiry/single use, property isolation, permission reduction, revocation, scoped
messaging, manager booking acceptance, audit integrity and deletion dependencies.
Browser checks cover owner, manager and tenant workspaces at desktop, 390 px and
320 px widths, including dialogs and errors. These checks use isolated databases
or mocked requests and do not send real invitations or alter deployed records.

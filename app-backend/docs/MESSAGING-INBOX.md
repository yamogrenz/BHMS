# Messaging directory and inbox

Active tenant and owner accounts can search other active tenants and owners by name. No lease, booking, or approved property is required. Admin, guest, inactive and self accounts are excluded. The directory returns only ID, display name, role and profile photo.

The chat header search filters conversations and shows matching **People**. Selecting a person opens the new-message form with that recipient selected. Choosing a recipient does not create an empty chat; Send creates/reuses the conversation and sends the message.

## Archive and delete

- **Archive** affects only the current user's inbox. Archived chats remain available in the Archived folder and can be moved back to Inbox.
- **Delete conversation** requires confirmation and hides the user's existing conversation history. It does not delete the other participant's copy.
- A genuinely new message brings an archived or deleted conversation back to Inbox. Messages hidden by a prior deletion remain hidden for that user. Retrying an already delivered message does not restore the chat.
- Archived conversations are excluded from inbox previews and unread badges.
- All reads and actions enforce membership on the backend. Deletion and message insertion lock the same conversation row so a simultaneous send cannot bypass the deletion boundary.

## Database

For an existing installation run `node scripts/database/migrate-messaging-inbox.js`, then restart the backend. Fresh setup and the dated migration runner also include `20261105-conversation-inbox-state.sql`.

Existing conversation IDs and messages are preserved. The legacy `tenant_id`/`owner_id` columns remain participant slots to avoid breaking existing references. Cross-role pairs retain their historical order; same-role pairs use ascending IDs. `chat_inbox_state` stores archive and deletion state per participant, including a message ID cutoff for hidden history.

## Verification

`node --test tests/integration/messaging-inbox.integration.test.js` uses connection-local temporary tables and does not edit application conversations.

## Message owner from a record

Browse rooms, property discovery, saved rooms, tenant bookings, tenant leases, visit details and the tenant overview use the same `MessageOwnerComponent`. The popup preselects the record's owner and includes the property/room context in the message. Sending stays on the current page; only **Open conversation** navigates to Messages. Closing returns to the underlying record, with unsent drafts protected by a discard confirmation.

The popup looks up the specific active owner through `GET /api/messages/contacts/:id`, then creates/reuses the conversation only when the tenant sends. A stable client message ID protects retries from duplicate messages. Loading, sending and error states are handled in the shared component.

Browser checks use mock API data:

```sh
node tests/browser/responsive-layout.cjs --browse-messages-only
node tests/browser/responsive-layout.cjs --dashboard-owner-messages-only
```
## Photo attachments in Message owner

Every shared **Message owner** popup supports up to three JPG, PNG or WebP photos (2 MB each), including photo-only enquiries. Tenants can enlarge or remove selected photos before sending. Closing an unsent photo draft prompts for confirmation, and retries reuse the same message ID.

Photos are validated and re-encoded as WebP on the backend, with image metadata removed. They remain within authenticated conversation history; they are not published under `/uploads`. Both participants can enlarge received photos in Messages. Deleting a conversation continues to hide its photos and messages only for that participant.

Existing installations: run `npm run db:migrate-message-photos` and restart the backend. Fresh database setup and the dated migration runner also include this migration. Existing text messages are preserved.

## Message tenant from owner records

Owner booking, visit and lease details use the same popup when **Message tenant** is pressed. The tenant is preselected, their role is verified through the contact endpoint, and the property/room context accompanies the message. Owners can attach, preview, enlarge and remove up to three photos (2 MB each), including sending a photo with just the record context.

Sending keeps the current record open. **Back to record** closes the successful popup; **Open conversation** is the explicit action for navigating to Messages. Unsent drafts retain discard protection.

Run `node tests/browser/responsive-layout.cjs --dashboard-tenant-messages-only` for owner-to-tenant popup, attachment and viewport checks using mock API data.


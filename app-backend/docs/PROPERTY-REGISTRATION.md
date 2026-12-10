# Property registration

Owners open **Properties  to  Add property** and submit the property details and listing photos in one step. Include the property name, address, Kalibo barangay, contact details and house rules. Add at least one photo of the building or shared areas. The first photo is the cover. Owners can enlarge, reorder or replace the photos. Room photos are added separately.

**Save draft** stores incomplete details and selected photos privately for the signed-in owner. Reopen Add property to continue the draft. Submission creates a **Pending** property and removes its saved draft.

## Admin review

Admins review the property under **Properties**. Approval lets the owner add rooms. A public room listing requires at least one room photo.

Admins can reject a pending submission with an explanation. The owner can open **Review feedback**, select **Edit and resubmit**, and send the corrected property back for review. The system tracks rejection separately from suspension of an approved property. Previously suspended records retain their status.

The property form uses listing photos. Historical permit records remain private under their existing access controls. See [Historical property permit records](PERMIT-RENEWALS.md).

## Deployment and checks

Run `npm run db:migrate` with the migration service credentials before deploying the updated API. Deploy the frontend and backend from the same release.

The PostgreSQL integration tests cover review, rejection, correction, resubmission and approval. The responsive browser scenario covers the same owner and admin controls using a mock API.

# Electricity and water bill receipt photos

Owners can attach one optional electricity receipt photo and one optional water receipt photo while creating a monthly room utility bill. The form supports preview, replacement and removal before issuance; the review step shows the selected photos. Photos are supporting documents and never mark a tenant charge as paid or change the split amounts.

Photos use the shared automatic preparation flow (JPEG, PNG and WebP, up to 100 MB original selection). Each submitted photo must fit the existing 5 MB prepared-receipt limit. The server validates the actual image, enforces the 40-megapixel decoder limit and normalizes it to WebP. Invalid images create neither a bill nor any charges. Photos, the bill and its charges commit in one transaction; failures roll back all of them.

`room_utility_bill_photos` stores the normalized bytes once per bill and kind. Charge lists contain only optional `electricity_receipt_url` and `water_receipt_url` references. Private downloads at `GET /api/payments/utilities/bills/:id/photos/:kind` require authentication and return `Cache-Control: no-store`. Access is limited to the property's owner and tenants with a charge on that issued bill, including after move-out. Other owners, future tenants, invited tenants and unrelated users cannot retrieve the photo. The photos are not public listing files.

The viewer downloads a blob using an Authorization header, opens it in a modal and revokes its object URL when the source/account changes or the component is destroyed. Upload preparation blocks review and issue until it finishes. Closing a photo viewer preserves the utility bill draft.

Tenants can open **Owner bill receipts** from the utilities line's **View Breakdown** in Monthly bills, or from a utility payment's details in Payment history. Combined monthly payments retain the bill-photo links on each utility allocation. Receipt metadata and image bytes load only when requested.

Apply `npm run db:migrate` before restarting the backend. The additive migration is `20261113-zzz-utility-bill-photos.sql`. Existing bills continue to work without attachments. This release attaches photos at bill creation; it does not replace an issued bill's supporting evidence.

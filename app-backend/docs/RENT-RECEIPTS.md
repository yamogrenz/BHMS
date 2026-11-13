# Rent receipts and owner review

Tenants pay the owner outside KALIrent, select their active leased room and rent month, then upload a JPG, PNG, or WebP receipt (maximum 5 MB). GCash, bank transfer, and cash receipts are supported. Reference numbers and configured GCash receiving details are optional.

The server gets the rent amount and owner from the active lease. Every tenant submission is pending, with no paid timestamp. A tenant cannot mark their own rent paid. Duplicate pending or paid submissions for the same booking/month are rejected; declined submissions can be resubmitted.

Owners open a payment record, inspect the receipt (click to enlarge), and confirm that they received the payment. Confirmation records the payment as paid and updates rent balances. Owners may decline with a reason shown to the tenant. Review is limited to the property's owner (or administrator), and a pending submission can only be reviewed once.

Online checkout and merchant onboarding have been removed. Old checkout and webhook endpoints return HTTP 410 without contacting a payment provider. Historical online payments, sandbox markers and database migrations remain for audit purposes; they cannot be approved as new receipt submissions. No existing payments are deleted or assumed paid.

Run `npm run db:migrate` for the dated system-improvement release migrations. They add actor audit events, session revocation and history protection. Paid records cannot be reopened through the generic update endpoint; payment deletion is blocked by the API and database trigger.

An owner can document a completed external refund with `POST /api/payments/:id/refund`, a reason and `confirmRefund: true`. This records the refund and preserves history; it does not send money. Confirmed payments offer a printable acknowledgment, explicitly labeled as an acknowledgment rather than a tax invoice.

Payment-provider credentials are no longer required. Existing email and database settings are unchanged.

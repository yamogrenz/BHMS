Owners can use **Payments → Record payment** for money received in cash, by GCash transfer or bank transfer. Select the tenant and rent month, or an issued electricity/water bill. Confirm receipt of the money and select **Record as paid**. A tenant receipt upload is not required.

The backend derives the rent balance from the accepted lease and existing paid records. Utility amounts come from the individual issued charge. The selected billing month/invoice is settled immediately and appears in the tenant's payment history, rent balance, and owner collections. The owner is stored as the submitter and reviewer with an audit event.

Paid bills and bills with pending receipts cannot be recorded twice. Review an existing pending receipt first. Rent entries lock the booking/lease/property, and utility entries lock the charge/property; tenant receipt submissions use the same locks. Tenant rent submissions also check payments made by owners. Another owner's tenants and unclaimed lease invitations are excluded.

Apply the additive migration with `npm run db:migrate`. The migration permits owner-recorded settlements against utility invoices while preserving the unique pending/paid payment per utility charge. Historical payments are preserved.

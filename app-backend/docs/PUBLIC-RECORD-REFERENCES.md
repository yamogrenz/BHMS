# Public record references

User-facing record labels use stable random references instead of sequential database IDs.

| Record | Prefix |
| --- | --- |
| Payment | PAY |
| Lease | LSE |
| Maintenance request | MNT |
| Support request | SUP |
| Property | PRP |
| Room | ROM |
| Visit request | VIS |

The dated migration backfills existing records and supplies defaults for new records. Each reference has 24 uppercase hexadecimal characters after its prefix, generated from a PostgreSQL random UUID. Unique indexes prevent duplicate references; triggers prevent changing issued references. They must be copied or searched as a complete value, not truncated in stored data.

Existing account UUIDs remain the account reference. New booking references use cryptographically random bytes; existing booking references remain valid. Issued acknowledgment numbers and financial snapshots are preserved for document reconciliation.

Internal numeric keys, API route parameters, foreign keys, room numbers, and payment-provider transaction references retain their existing meaning. Display references are not access tokens. Existing authentication and ownership checks must protect every record read and write, including PDFs and attachments.

Run `npm run db:migrate` before starting the updated API. The normal migration runner verifies historical checksums and applies the new migration transactionally. It also refreshes system-generated support links and notification labels; it does not rewrite user messages or issued financial documents.

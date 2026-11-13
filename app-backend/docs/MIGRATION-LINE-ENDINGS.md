# Listing-photo migration checksum repair

Resolved locally on November 12, 2026.

`20261108-z-property-listing-photos.sql` was applied with LF line endings, then converted to Windows CRLF. The migration runner hashes the exact file bytes, so the conversion caused a mismatch without changing the SQL statements.

| Version | SHA-256 |
| --- | --- |
| Stored ledger / restored LF file | `aa441d9a7c579b9553ac016766cee73c3cebacb8efb4c7dfed241b984079af47` |
| Converted CRLF file | `189e82560a55655c91f9a35e41d5ad5e6ec963bf31b52ea98b13b240289651c5` |

The repair restores the LF file and adds a scoped `text eol=lf` rule in `database/migrations/.gitattributes`. Existing ledger checksums and timestamps remain unchanged. The property image column and private draft table were present, and no permit documents were incorrectly classified as public listing photos.

The standard `npm run db:migrate` now succeeds. It also records `20261110-message-photos.sql`, which the older dedicated photo migrator had executed without inserting a ledger entry. Its column, default and validated constraint were already present; its idempotent SQL preserves existing messages. A second standard run applies nothing. Final verification finds no checksum mismatches, missing source files or pending dated migrations.

Local verification evidence is in `artifacts/migration-line-endings-20261112/before.json` and `after.json`. These ignored artifacts contain migration metadata, not credentials or user records.

Keep applied migration bytes immutable. For future SQL changes, create a new dated migration. This repair preserves strict checksum validation; it does not reset the database or replace stored checksums.

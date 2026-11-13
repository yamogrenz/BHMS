# Payment acknowledgments

Confirmed payments issue an acknowledgment in the same PostgreSQL transaction as the payment. Uploading proof, declining proof, pending payments, zero amounts, and gateway test payments do not issue acknowledgments. Cash recorded by an owner and confirmed reservation payments use the same mechanism.

`20261113-payment-acknowledgments.sql` adds immutable document headers and payment allocation snapshots. A receipt group shares one document and one tenant notification. A transaction rollback also rolls back its acknowledgment. Numbers use `ACK-<Manila issuance year>-<document sequence>`; sequence gaps after rollbacks are normal.

Names, room/property labels, payment method/reference, paid/confirmed dates, allocation amounts, utility breakdown and the known remaining balance are captured at issuance. Remaining balance is for the specific bill at confirmation, not the tenant's entire account. Later room/rate/profile edits cannot rewrite the snapshot. Confirmed monetary fields cannot be edited; refunds remain separate payment audit events. The original amount and number remain visible after a refund.

Existing real paid payments and refunds with a recorded paid date are backfilled without notifications. These documents are explicitly historical: party details reflect the records available at migration, and an original remaining balance is not guessed.

The tenant, original receiving owner, or admin can request `GET /api/payments/:id/acknowledgment`. Add `?format=pdf` for the actual PDF attachment. Every request is authenticated and scoped before data or a PDF is generated. Responses are private/no-store; neither public receipt URLs nor access tokens in URLs are used. The included Noto Sans font is distributed under the accompanying Open Font License.

Open a confirmed payment in Payment history to use View acknowledgment, Download PDF, or Print. Refunded payments retain these actions. The document is a payment acknowledgment, not a tax invoice or a representation that KALIrent processed a bank transfer.

Deploy dependencies with `npm ci`, apply migrations with `npm run db:migrate`, deploy the frontend build, and restart the API instances. Include `src/assets/fonts` in the backend deployment. No real payments or email deliveries are created by the integration tests; they use an isolated schema.

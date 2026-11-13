# One-time room deposit payments

Required deposits use the saved lease agreement amount, separate from monthly rent and electricity/water charges. Choosing or editing a deposit rule does not collect money or create a paid record.

## Tenant

1. After the booking is accepted and its lease is active, open **Payments → Required deposit**, or open the lease details and choose **Pay deposit**.
2. Pay the owner outside KALIrent using the agreed method. GCash receiving details appear when configured.
3. Select the payment method and upload a JPG, PNG or WebP receipt, up to 5 MB. A reference number is optional.
4. Submit the receipt. Its status is **Pending verification** until the owner approves it. A declined receipt can be corrected and resubmitted.

No monthly billing period is attached to a deposit. None/zero-deposit agreements, pending bookings and unclaimed invitations do not offer deposit payments.

## Owner

- Open a deposit payment record to review its photo and details. Confirm only after receiving the money, or decline it with a reason. Approval closes the confirmation and returns to the paid payment details.
- For cash or another payment already received, use **Record payment → Tenant who paid → Room deposit (one-time)**, select the room and method, then confirm receipt. No tenant upload is needed.
- The **Deposit** history filter separates these records from rent, utilities and other payments. Confirmed payments can be printed as acknowledgments.

## Balances and safeguards

- The backend derives the remaining amount from the saved deposit requirement and actual deposit payments. The tenant cannot choose an arbitrary amount. Historic partial payments reduce the outstanding amount to the centavo.
- A pending receipt blocks another receipt or owner cash entry for the same deposit. Fully paid deposits cannot be paid again. Transaction locks protect simultaneous submissions.
- Every endpoint checks the booking's tenant or the property's owner. Test payments and rent/utility records never satisfy a deposit balance.
- A documented external refund preserves the original record and does not automatically require repayment. It does not transfer money. Refund policy and deductions remain an agreement between owner and tenant.
- Existing payment history/audit fields record who submitted, verified or refunded the payment and when. No gateway credentials or automated transfers are used.

This feature uses the existing payment schema and the previously introduced deposit requirement snapshots. It needs no additional migration beyond the required deposit rule migration.

## Verification

`tests/integration/deposit-payments.integration.test.js` uses an isolated PostgreSQL schema to verify authorization, immutable amounts, receipts, cash entries, review consent, duplicates, concurrent requests, refunds and legacy balances.

Frontend tests cover deposit selection, no billing month, pending/settled states, owner review, account changes and lease actions. The mocked browser scenario runs without real payments:

```powershell
node tests/browser/responsive-layout.cjs --deposit-payments-only
```

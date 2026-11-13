# Tenant monthly bill summary

The tenant Payments tab displays an itemized **Outstanding balance** for rent and electricity/water shares. Deposits are separate, in an expandable **Room deposit** section. Confirmed deposits display their held amount; refunds retain their existing history.

## One receipt, separate bill allocations

- The server includes unpaid rent due through the next seven days, including arrears on accepted active leases, and issued unpaid utility charges. Rent uses the lease's saved due-date rule. Partial historical receipts reduce the balance; rent with unallocated historical payments requires owner review first.
- Bills are grouped by owner and receiving account. Payments to different owners or GCash accounts need separate receipts.
- **Pay Total Bill** opens an itemized receipt form. The tenant pays the owner outside KALIrent and uploads one image for that total. This does not initiate a transfer or charge a payment gateway.
- A single receipt creates separate rent/utility payment allocations, linked by `receipt_group_id`. The image and optional reference are stored on the first allocation. Monthly rent balances, utility shares, reports and per-payment audit events continue to use the original bill allocations.
- Owners open the receipt details and verify the complete total once. Approval, decline and documented full refunds update every allocation in one transaction. A decline requires a reason; approval requires confirmation of money received.
- Payment history groups allocations into one receipt entry. Details and printed acknowledgments show the included bills. Filtering a room or bill type does not change the receipt's complete total.

## Consistency

The backend recalculates the submitted total and checks every selected bill, tenant, receiving account and pending/paid state. Changed amounts or receiving details require reopening the form. Property locks and existing per-bill uniqueness rules prevent simultaneous submissions from creating duplicates. Any allocation failure rolls back the entire receipt. No deposit is included in a monthly bill.

## Setup and verification

Run `npm run db:migrate` before starting the updated backend. Migration `20261101-combined-payment-receipts.sql` adds a nullable group ID and index without changing existing payment amounts or statuses.

Coverage includes isolated PostgreSQL tests for account separation, authorization, amounts, duplicates, concurrent submissions, partial historical payments, rollback and grouped review/refund. The mocked responsive browser flow runs with:

```powershell
node tests/browser/responsive-layout.cjs --monthly-invoices-only
```

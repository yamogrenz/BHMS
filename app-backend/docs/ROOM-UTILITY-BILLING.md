# Monthly room electricity and water bills

Owners use **Payments → Electricity & water → + Room bill**. Select a room and billing month, enter the whole-room electricity and water totals, and review each tenant's share before issuing the charges.

The bill counts distinct tenant accounts with an active, accepted lease whose start date is on or before today in the Philippines and whose move-out date is after today (or absent). Pending bookings, unclaimed invitations, future move-ins, ended leases, and vacant capacity slots do not count. If a tenant has duplicate active assignments for the same room, only their latest current lease receives a charge. Each registered tenant is counted once; room capacity is never the divisor.

Example: a five-slot room with three current tenants and PHP 1,000 electricity plus PHP 500 water produces three PHP 500 utility charges. With five current tenants, each charge is PHP 300. Electricity and water remain separate line items.

Calculations use integer centavos. Each utility total is divided evenly, distributing leftover centavos deterministically by tenant ID; water's remainder rotates after electricity's remainder. This preserves both bill totals and keeps combined shares within one centavo of each other. Zero electricity or zero water is supported, but the combined bill must cover at least one centavo per tenant and cannot exceed PHP 9,999,999,999.99.

## Issuance and payment

- A room has at most one bill per calendar month. Issuing a duplicate returns 409 without adding charges.
- The owner reviews current tenant IDs before issuance. If the tenant list changes, issuance returns 409 and the owner must reopen the form and review the updated split.
- Issuance uses a transaction, room/property locks, and serializable isolation. Either the entire bill and all tenant charges are created, or none are.
- Issued participant lists, lease/booking references and shares are frozen. Later move-outs do not silently recalculate an existing bill. An issued bill is preserved and cannot be edited/deleted through this feature.
- Tenants see their charges in **Payments → Electricity & water**. The list refreshes automatically while the page is visible.
- A charge is initially **Unpaid**, with no payment receipt record and no collected revenue. Rent and utility charges remain separate.
- Tenants pay externally, then submit a receipt for the specific utility charge. The server supplies the exact amount, booking and month; client overrides are ignored. Tenants can settle an issued charge after their lease ends.
- The property owner reviews the utility receipt through the existing payment details/confirmation flow. Only explicit verification marks it **Paid**. Declined receipts remain in history, and the tenant can resubmit. A unique partial index allows only one pending or paid receipt per utility charge. Documented external refunds reopen the charge for payment without erasing history.
- The payments table lists utility receipts as `utility` so rent balances and rent reminders remain unaffected. Owner collection reports already group these payments under utilities/other rather than rent.

## Payment workspace and notifications

Owner and tenant Payments use compact summaries, consistent filters and receipt history. On wide tenant screens, rent reminders and utilities sit side by side. Phone layouts use record cards and an expandable utility bill list; owners can expand issued bills without losing space for receipt review. Short desktop/landscape screens retain a usable, scrollable history area.

Tenant bell notifications and the Payments sidebar badge include rent due within the existing seven-day reminder window and newly issued electricity/water charges. Each combined electricity/water charge produces one notification. Selecting a utility notification opens Payments, expands utilities and focuses the matching charge. Rent notifications open the corresponding rent form or pending receipt.

Billing notifications are account-scoped and stored in `account_notifications`. Stable event keys prevent duplicate notifications across refreshes/devices. Rent stages follow the existing week/soon/tomorrow/today reminder keys; superseded stages are acknowledged. Pending/paid receipts remove their associated bill/reminder from unread counts while keeping history. Visiting Payments acknowledges the sidebar independently; opening a notification, paying/viewing a utility receipt, or marking all read acknowledges the bell notification. Tenant self-actions do not create new bill alerts.

The server reuses the same rent query/calculation as `/payments/reminders`. No additional database migration is needed beyond the existing notifications and utility billing tables. Browser coverage: `--payment-notifications-only`, `--owner-payments-layout-only`, and `--tenant-payments-layout-only`.

## Database and API endpoints

Apply `npm run db:migrate` before restarting the backend. Fresh database setup includes the dated migration automatically. Migration: `database/migrations/20261031-room-utility-billing.sql`.

Authenticated endpoints under `/api/payments/utilities`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/rooms` | Owner's rooms and current eligible tenants for review |
| GET | `/` | Owner's issued tenant charges, or tenant's own charges |
| POST | `/` | Owner issues `{roomId,billingMonth,electricity,water,expectedTenantIds}` |
| GET | `/charges/:id` | Accessible charge and current receipt status |
| POST | `/charges/:id/receipt` | Tenant submits `{paymentMethod,referenceNumber?,proofImage}` |

Receipt review remains `PUT /api/payments/:id`, requiring owner authorization, an attached receipt and explicit confirmation for marking paid. Declines require a reason. Utility receipts use `payments.utility_charge_id`; `rent_month` stores their billing month, and `payment_for='utility'` separates them from rent accounting.

Tables: `room_utility_bills` and `room_utility_charges`. Foreign keys preserve room/lease/booking history when issued charges exist.

## Validation

Focused backend tests: `node --test tests/unit/utility-billing.test.js tests/integration/utility-billing.integration.test.js`. Integration fixtures are connection-local temporary tables; no real bills, receipts, notifications or emails are created.

Frontend: `components/utility-bills/utility-bills.component.spec.ts`. Browser flow: build the frontend, then run `node tests/browser/responsive-layout.cjs --utilities-only`. The browser scenario uses mocked APIs and covers issuing a three-person split, utility receipt upload, owner confirmation, and paid display on desktop, mobile and landscape sizes.

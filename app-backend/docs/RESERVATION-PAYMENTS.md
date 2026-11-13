# Reservation payments

Owners can enable a reservation payment in Add room or Edit room. Existing rooms default to zero (disabled). Amounts apply per tenant/spot and cannot exceed one month's rent.

Owners choose a tenant-cancellation policy: a full refund before move-in, or non-refundable. An optional note explains the policy. Owner cancellations and unavailable spots always require a full refund. The amount, policy, note and payment window are saved when the tenant accepts them; later room edits do not change that agreement.

## Booking and payment flow

1. A tenant accepts the displayed fee and cancellation policy and sends a booking request. Pending requests do not hold inventory.
2. The owner accepts the request. The booking becomes `awaiting_payment`, with a spot held for the configured 1–72 hours (default 24). A lease is not created yet.
3. The tenant pays the owner directly by GCash, bank transfer or cash, then submits a receipt photo. This becomes `payment_review`. The spot remains held during review. Owners can alternatively record funds they have actually received.
4. Only verification of actual funds confirms the booking and creates the lease. The payment is recorded once as reservation income. A separate credit reduces the first rent bill, payment forms, reminders and lease balances; no duplicate rent payment is created.
5. An unpaid deadline releases the spot automatically. Late payment proof receives refund review and cannot revive an expired booking. A receipt decline gives the tenant another payment window and preserves the failed receipt and reason.

Room inventory is locked before booking and payment updates. Holds and active leases count toward capacity, preventing concurrent acceptances, payment verification and manual lease creation from selling the same spot.

## Cancellation and refunds

Confirmed reservations can be cancelled in booking details before the move-in date. Unconfirmed requests can still be cancelled if the move-in date passes while awaiting review; received funds then require a full refund. Other outstanding rent or deposit payments must be resolved first. After a confirmed stay begins, use the lease lifecycle.

Verified tenant cancellations follow the accepted policy, including a receipt verified after the tenant cancelled. An owner cancellation or unavailable spot requires a full refund. The owner/admin records a refund only after returning the full amount outside KALIrent, with a reference, reason and explicit confirmation. KALIrent does not initiate transfers.

Reservation agreements, payment records and audit events are retained. Dedicated reservation endpoints prevent generic payment review/refund or booking edit/delete actions from bypassing the lifecycle. First-rent credits also prevent changing the credited lease's rate or rent schedule through the ordinary lease editor.

## Operation and deployment

- Apply dated migrations with `npm run db:migrate`, then restart every API instance. New installations include the migration through `npm run db:setup`.
- Keep at least one API instance running. Its reservation worker runs at startup and every minute. Inventory queries exclude expired unpaid holds immediately, even before the worker updates the displayed status.
- After 24 hours without receipt review, the worker creates one linked Support request and notifies the tenant and administrators. Receipt-review holds remain until an owner/admin resolves the payment. This also covers refund reviews for ended reservations.
- Owners and tenants receive booking notifications for acceptance, receipt submission/decline, expiry, verification, cancellation and refunds.
- The admin can open the reservation controls from the linked Support request. Owners and tenants also see them in booking/payment details.
- Receipt photos use the existing financial-proof limit of 5 MB. This is separate from messaging attachments.

## Verification

`tests/integration/reservation-payments.integration.test.js` uses an isolated schema to exercise owner configuration, quote acceptance, concurrency, inventory, payment verification, expiry, review escalation, both cancellation policies, late funds, refund permissions, immutable agreements and reduced first-rent collection. `tests/browser/responsive-layout.cjs --reservation-payments-only` checks desktop and phone cards and confirmations using mocked records.

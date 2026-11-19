# Booking flow and user guidance

## Tenant journey

1. Browse a room and choose **Request booking**. Select move-in details first, then review the price, required deposit and cancellation policy before submitting. Transient rooms use the selected arrival time and at least one full day.
2. A successful submission shows a persistent confirmation with the booking reference, selected dates, price and next steps. The request is pending: no payment is due and no inventory is held yet.
3. Open **My bookings** to see the next action. Owner acceptance with a reservation payment starts a temporary hold and displays the exact payment deadline in Philippine time. Zero-fee acceptance confirms the booking directly.
4. Pay the agreed receiving account and submit proof. A screenshot alone does not confirm the booking. During payment review, the room or spot remains held and the tenant is told not to pay again.
5. The owner verifies actual received funds before confirmation. Verified reservation payments credit the first rent bill or transient stay total. Payment acknowledgment records are available under Payments.

## Owner decisions

- Review availability, dates and the saved price before accepting. Acceptance rechecks capacity while holding the inventory lock. Other applicants remain pending.
- A decline requires a reason of 5–500 characters, including bulk declines. The reason is stored in `bookings.decline_reason`, shown to the tenant and kept separate from the tenant's original special requests. Paid reservation declines also retain an audit event.
- Use **Confirm payment received** only after checking the actual account transaction. Funds, booking confirmation and refunds have separate statuses and explanations.
- Unpaid holds expire automatically. Late funds require review and cannot silently reopen an expired reservation. Resolve outstanding payment/refund work before archiving.

## Cancelling an accepted reservation

Tenant and owner booking details use one focused cancellation popup for monthly reservations and transient stays. It loads a fresh server summary showing the room, move-in date, payment review status, verified funds, refund due and amount retained under the saved policy. A reason and explicit **Confirm cancellation** are required; **Keep reservation** closes the popup without changing the booking.

The submitted summary token is checked again while holding the room and booking locks. If payment or booking details changed, no cancellation is saved; the popup refreshes its summary and keeps the reason for another review. Unpaid cancellation needs no owner approval. Submitted receipts remain pending, and cancellation never marks actual funds refunded. Existing lifecycle checks prevent ordinary cancellation of started monthly tenancies or checked-in transient stays.

An accepted reservation that is cancelled before its tenant submits proof can still receive proof of an earlier payment. This opens payment/refund review while the booking remains cancelled and inventory remains released. It cannot recreate a lease or revive the reservation. The UI explicitly tells the tenant not to make a new payment. Existing archive checks keep unresolved payment/refund work visible.

## Existing payment terms

Monthly reservation windows retain their configured duration (default 24 hours). Transient windows default to 4 hours, with owner options of 2, 4, 6 or 12 hours, capped at arrival. Existing accepted terms stay unchanged. Cancellation policies and prices are reviewed before submission and saved on the booking.

## Rollout

Apply `npm run db:migrate`, including `20261118-booking-decline-reason.sql`, before restarting the API. Deploy the matching frontend: booking declines now require a reason on both single and bulk endpoints. Migration history must remain immutable.

## Validation

The implementation was checked with the backend unit suite, isolated database integration suite, targeted Angular booking/browse/payment tests and a production frontend build. Browser scenarios cover the two-step request flow, submission confirmation, reservation payment verification and decline-reason popup across desktop and phone sizes.

These checks use test data. They do not initiate real transfers, send messages to real users or establish production deployment readiness.

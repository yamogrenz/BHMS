# Transient stays

Transient listings reserve the **whole room** for check-in/check-out dates. `capacity` is the maximum number of guests, not independently bookable beds.

Owners set a daily price, maximum guests and a cancellation policy. Arrival and departure time controls are absent from the owner Add/Edit room forms. Monthly rent and monthly security deposits are zero for these listings. Existing transient listings require an explicit price before appearing in public browsing; old booking agreements retain their original terms.

## Booking and payment flow

1. Guest selects a future move-in date and time in Philippine time, whole days of stay (1–365), and guests. Each day is 24 hours. The server calculates departure at the same time after the selected number of days; the guest cannot supply a different departure. Availability checks use exact arrival/departure times, with adjacent stays allowed and even a one-minute overlap rejected. The price, duration, total, times and accepted policy are snapshotted.
2. Owner or admin accepts one request. A room lock protects overlapping dates, including concurrent acceptances. Other requests remain pending. Adjacent stays can share a check-out/check-in date.
3. Owners choose a payment window of **2, 4, 6 or 12 hours**, with **4 hours** as the default. The booking snapshots this choice when the tenant accepts the quote. On owner acceptance, the payment deadline is the earlier of acceptance plus the agreed window or move-in time (Philippine time). A one-day reservation deposit reduces the total; it is not an extra charge. An unpaid hold expires automatically. A submitted receipt retains the hold during review and escalates to Support after the separate two-hour review period. Declining a receipt gives a fresh agreed window, capped at move-in; once move-in has passed it expires instead.
4. Owner/admin verifies actual received funds. The booking is confirmed without a monthly lease. Late funds for an expired or unavailable stay require refund review and never revive it.
5. Guest submits the exact remaining balance receipt, or the owner/admin records received funds. Proof alone does not mark the balance paid. Verified payments issue immutable payment acknowledgments in the same transaction.
6. Owner/admin checks in the guest during the booked dates after all payments are verified, then checks out to complete the stay. No recurring monthly rent or utility allocations are created.

## Cancellations

Owner/admin cancellation or an unavailable room requires a full refund. For guest cancellation, the accepted refundable policy returns all verified payments; the non-refundable policy retains only the reservation deposit and returns the rest. Pending funds are reviewed before deciding their treatment. Refund actions document funds already returned outside KALIrent; they do not transfer money.

Use the stay actions inside booking details for balance payments, check-in/out, cancellation and refunds. Generic payment review/refund endpoints cannot bypass these checks. Existing monthly booking and lease flows retain their behavior.

## Database and validation

The normal migration runner applies `20261115-transient-stays.sql` and `20261115-transient-tenant-schedule.sql`; never edit applied migration history. The follow-up adds `tenant_scheduled` so existing property-time agreements retain their dates and times. New day stays require matching arrival/departure times. Issued acknowledgments are immutable; future receipts include the agreed date/time range and days of stay. The existing `nightly_rate_cents`/`stay_nights` column names remain for compatibility and hold the daily price/day count for new stays.

Relevant checks:

- `npm test`: backend unit suite.
- `tests/integration/reservation-payments.integration.test.js`: isolated schema checks for monthly and transient payments, date overlaps, role access, late money, refunds and acknowledgments.
- Frontend tests: transient booking review, stay payment controls, room creation, price units, browsing and owner financial totals.
- `npm run test:browser -- --only=transient-stays,room-create,booking-request,reservation-payments,property-discovery,owner-overview`: mocked desktop/mobile browser scenarios.

Restart the backend after updating its source. Payment-provider settlement and real email delivery are outside these mocked browser checks.

## Payment-window upgrade and reminders

`20261116-transient-payment-windows.sql` upgrades former fixed two-hour room settings to the four-hour listing default for future requests. Existing booking snapshots and issued deadlines are preserved, including pending requests already submitted with accepted terms. Subsequent owner edits affect new requests only. Monthly room payment windows retain their separate 1–72 hour setting.

My bookings and its payment details show the exact deadline in Philippine time and a remaining-time indicator. The existing one-minute reservation worker creates one in-app reminder in the final hour of an unpaid transient hold (or on its next run for a shorter hold). A unique event key per tenant, booking and deadline prevents duplicate reminders across retries and concurrent workers. Submitted receipts, expired holds and monthly bookings receive no transient deadline reminder. The backend must remain running; reminders are in-app, not email or push delivery.

# Booking acceptance emails

When an owner (or administrator) accepts a booking that requires a reservation
payment, KALIrent queues an email for that booking's tenant. This covers monthly
and transient bookings, including acceptance through the owner selection action.
Pending requests, declined requests and bookings without a reservation payment do
not generate this payment email.

The email includes the room/property, booking reference, reservation amount,
agreed payment window, exact deadline in Philippine time (UTC+8), and a link to
**My bookings**. It explains that payment proof must be submitted before the
deadline and payment verification is required for confirmation. For transient
stays, the saved deadline can be earlier than the configured window when move-in
is sooner. The email never changes the deadline or sends receiving account
numbers; tenants review the receiving details in their signed-in booking.

Delivery uses the existing `auth_mail_outbox` and mail worker, with encrypted
payloads and up to five delivery attempts, 30 seconds apart. The worker checks
for jobs every two seconds. The job commits with the booking, so rolled-back
acceptances cannot send an email. Retries use a stable provider idempotency key.
Before delivery, the worker checks that payment is still due under the same
deadline; cancelled, expired, paid or submitted-for-review bookings are skipped.
Jobs expire at the reservation deadline. Delivery failures do not undo acceptance
or extend the payment window. The existing in-app notification is retained.

Use the existing backend email configuration:

- `RESEND_API_KEY`
- `INVITATION_EMAIL_FROM` on a verified sender domain
- `APP_PUBLIC_URL` set to the frontend origin (HTTPS in production)
- `AUTH_DATA_KEY`, already required for encrypted authentication data

Restart the backend after deploying the change. No new migration or new email
worker is needed. New acceptances trigger emails; existing accepted bookings are
not backfilled. Test a new acceptance in staging to verify actual delivery with
the configured sender. Automated tests mock the provider and do not send emails.

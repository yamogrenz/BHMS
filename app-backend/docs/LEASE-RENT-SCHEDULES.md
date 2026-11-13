# Monthly rent due schedules

Owners choose **On the lease start day**, **One month after lease start**, or **Choose a first due date** when adding a lease. The same setting can be changed in **Edit lease**, with the existing review and discard confirmation.

For a November 14 start, start-day billing begins November 14; after-first-month billing begins December 14. A custom date must be a real date on or after move-in and before the planned lease end. That date's day anchors subsequent monthly dues. Short months use their last day, then return to the original anchor in longer months: January 31 with payment after one month gives February 28/29, then March 31. No charge or reminder appears before the first due date or on/after move-out.

Existing leases and booking-created leases retain their schedule until an owner changes it. Previously saved `month_start` and `month_end` calendar modes remain supported and appear in Edit lease when applicable. Older API clients that omit schedule fields preserve the saved values during edits.

API field `rentDueTiming` accepts `lease_start`, `after_first_month`, `custom`, and the two legacy calendar modes. `rentDueDate` is a date-only YYYY-MM-DD for custom schedules, otherwise null. Responses expose `rent_due_timing`, `rent_due_date`, and calculated `first_rent_due_date` on lease records. Both stored fields participate in the lease edit version to prevent stale overwrites.

Billing status, rent reminders, tenant milestones, invitation previews, and lease detail labels use the selected schedule. Schedule edits apply to the current monthly balance and future reminders immediately. Existing payment receipts and their billing months are preserved; changing a schedule does not record, collect, or refund a payment. Payment entry still supports valid lease months for historical and advance receipts.

Apply the additive migration with `npm run db:migrate` and restart the backend after updating code.

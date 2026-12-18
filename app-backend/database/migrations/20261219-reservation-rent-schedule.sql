-- Payment verification creates the lease later. Keep the approved terms on
-- the booking while the spot is held. Older holds use the move-in day.
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS lease_due_timing text,
  ADD COLUMN IF NOT EXISTS lease_due_date date;

ALTER TABLE bookings ADD CONSTRAINT bookings_lease_schedule_check CHECK (
  (lease_due_timing IS NULL AND lease_due_date IS NULL) OR
  (lease_due_timing IS NOT NULL AND (
    (lease_due_timing IN ('lease_start','after_first_month') AND lease_due_date IS NULL) OR
    (lease_due_timing = 'custom' AND lease_due_date IS NOT NULL AND
      lease_due_date >= move_in_date AND (move_out_date IS NULL OR lease_due_date < move_out_date))
  ))
);

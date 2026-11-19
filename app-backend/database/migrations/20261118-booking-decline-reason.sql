-- Keep the owner's decision separate from the tenant's original special requests.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS decline_reason TEXT;
ALTER TABLE bookings ADD CONSTRAINT bookings_decline_reason_length
  CHECK (decline_reason IS NULL OR char_length(decline_reason) BETWEEN 5 AND 500);

-- Existing properties keep their original approval state and may have no historic metadata.
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS permit_details JSONB;

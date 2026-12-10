ALTER TABLE boarding_houses
  DROP CONSTRAINT IF EXISTS boarding_houses_status_check,
  DROP CONSTRAINT IF EXISTS boarding_houses_rejection_reason_check,
  ADD CONSTRAINT boarding_houses_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS review_revision INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT boarding_houses_rejection_reason_check CHECK (
    (status = 'rejected' AND rejection_reason IS NOT NULL
      AND char_length(btrim(rejection_reason)) BETWEEN 5 AND 500)
    OR (status <> 'rejected' AND rejection_reason IS NULL)
  );

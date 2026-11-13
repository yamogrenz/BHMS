ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS otp_hash TEXT;
ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
-- Legacy reset links have no verified_at and cannot bypass email-code verification.

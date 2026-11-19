-- Owner availability is independent of administrator approval/suspension.
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS owner_deactivated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS owner_deactivated_at TIMESTAMPTZ;

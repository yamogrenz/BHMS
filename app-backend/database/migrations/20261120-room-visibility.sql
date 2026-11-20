-- Keep existing listings visible; owners can unlist individual rooms without
-- changing occupancy, property approval, or any booking and payment history.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;

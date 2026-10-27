-- Preserve legacy records as unattributed rather than guessing who submitted them.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS submitted_by_role VARCHAR(20)
  CHECK (submitted_by_role IN ('tenant', 'owner', 'admin'));

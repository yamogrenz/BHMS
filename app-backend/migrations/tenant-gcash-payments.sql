-- Manual GCash transfers: tenants submit evidence; only owners verify receipt.
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS gcash_account_name VARCHAR(120);
ALTER TABLE boarding_houses ADD COLUMN IF NOT EXISTS gcash_number VARCHAR(20);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS submitted_by_role VARCHAR(20)
  CHECK (submitted_by_role IN ('tenant', 'owner', 'admin'));
ALTER TABLE payments ADD COLUMN IF NOT EXISTS rent_month DATE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS proof_image TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gcash_account_name VARCHAR(120);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gcash_number VARCHAR(20);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS review_note VARCHAR(500);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS tenant_rent_payment_month_unique
  ON payments (booking_id, rent_month)
  WHERE submitted_by_role='tenant' AND payment_for='rent' AND rent_month IS NOT NULL
    AND payment_status IN ('pending','paid');
CREATE UNIQUE INDEX IF NOT EXISTS tenant_gcash_reference_unique
  ON payments (UPPER(reference_number))
  WHERE submitted_by_role='tenant' AND payment_method='gcash' AND rent_month IS NOT NULL
    AND reference_number IS NOT NULL AND payment_status IN ('pending','paid');

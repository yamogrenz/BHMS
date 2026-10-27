-- Every checkout is initiated by the tenant for one selected rent month, never a mandate.
ALTER TABLE payment_gateway_attempts ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

-- Hosted checkout records contain no merchant secrets. Keys stay in server configuration.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_provider VARCHAR(20);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_session_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_payment_id TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_livemode BOOLEAN;
CREATE UNIQUE INDEX IF NOT EXISTS payment_provider_transaction_unique
  ON payments (payment_provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
-- Sandbox payments must never prevent a real rent payment for the same month.
DROP INDEX IF EXISTS tenant_rent_payment_month_unique;
CREATE UNIQUE INDEX tenant_rent_payment_month_unique
  ON payments (booking_id, rent_month, (COALESCE(gateway_livemode,true)))
  WHERE submitted_by_role='tenant' AND payment_for='rent' AND rent_month IS NOT NULL
    AND payment_status IN ('pending','paid');
CREATE TABLE IF NOT EXISTS payment_gateway_attempts (
  id UUID PRIMARY KEY,
  payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  owner_id BIGINT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor>0),
  livemode BOOLEAN NOT NULL,
  credential_fingerprint TEXT NOT NULL,
  request_payload JSONB NOT NULL,
  session_id TEXT UNIQUE,
  checkout_url TEXT,
  creation_started BOOLEAN NOT NULL DEFAULT FALSE,
  creating_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

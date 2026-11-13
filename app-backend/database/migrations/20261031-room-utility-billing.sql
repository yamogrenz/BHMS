CREATE TABLE IF NOT EXISTS room_utility_bills (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  billing_month DATE NOT NULL CHECK (EXTRACT(DAY FROM billing_month)=1),
  electricity_cents BIGINT NOT NULL CHECK (electricity_cents BETWEEN 0 AND 999999999999),
  water_cents BIGINT NOT NULL CHECK (water_cents BETWEEN 0 AND 999999999999),
  tenant_count INTEGER NOT NULL CHECK (tenant_count>0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (electricity_cents+water_cents BETWEEN tenant_count AND 999999999999),
  UNIQUE(room_id,billing_month)
);
CREATE TABLE IF NOT EXISTS room_utility_charges (
  id BIGSERIAL PRIMARY KEY,
  bill_id BIGINT NOT NULL REFERENCES room_utility_bills(id) ON DELETE RESTRICT,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  lease_id BIGINT NOT NULL REFERENCES leases(id) ON DELETE RESTRICT,
  booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  electricity_cents BIGINT NOT NULL CHECK (electricity_cents>=0),
  water_cents BIGINT NOT NULL CHECK (water_cents>=0),
  CHECK (electricity_cents+water_cents>0),
  UNIQUE(bill_id,tenant_id)
);
CREATE INDEX IF NOT EXISTS utility_charges_tenant ON room_utility_charges(tenant_id,bill_id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS utility_charge_id BIGINT REFERENCES room_utility_charges(id) ON DELETE RESTRICT;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS utility_payment_kind;
ALTER TABLE payments ADD CONSTRAINT utility_payment_kind CHECK (utility_charge_id IS NULL OR (payment_for='utility' AND rent_month IS NOT NULL AND submitted_by_role='tenant' AND payment_provider IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS utility_charge_receipt_unique ON payments(utility_charge_id)
  WHERE utility_charge_id IS NOT NULL AND payment_status IN ('pending','paid');

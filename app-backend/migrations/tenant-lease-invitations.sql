-- Run with psql -v ON_ERROR_STOP=1 -f migrations/tenant-lease-invitations.sql.
-- Existing duplicate emails (ignoring case) must be resolved before this migration.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status VARCHAR(24) NOT NULL DEFAULT 'active';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users ADD CONSTRAINT users_account_status_check CHECK (account_status IN ('active','pending_invitation'));
CREATE UNIQUE INDEX IF NOT EXISTS users_normalized_email_unique ON users (lower(email));
DO $$
DECLARE status_check RECORD;
BEGIN
  FOR status_check IN SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid='leases'::regclass AND c.contype='c' AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='leases'::regclass AND attname='status')]::smallint[]
  LOOP EXECUTE format('ALTER TABLE leases DROP CONSTRAINT %I',status_check.conname); END LOOP;
END $$;
ALTER TABLE leases ADD CONSTRAINT leases_status_check CHECK (status IN ('active','ended','cancelled','terminated','pending_verification'));
CREATE TABLE IF NOT EXISTS tenant_lease_invitations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  used_at TIMESTAMPTZ,
  delivery_status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','sent','failed')),
  provider_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tenant_lease_invitations_lease_idx ON tenant_lease_invitations(lease_id,created_at DESC);
COMMIT;

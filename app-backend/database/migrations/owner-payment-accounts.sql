CREATE TABLE IF NOT EXISTS owner_payment_accounts (
  owner_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  encrypted_credentials TEXT,
  credential_fingerprint TEXT,
  livemode BOOLEAN,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS owner_payment_account_key_unique
  ON owner_payment_accounts(credential_fingerprint) WHERE active=TRUE;

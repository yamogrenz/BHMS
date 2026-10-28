-- Additive migration: existing merchant credentials and pending payments are preserved.
CREATE TABLE IF NOT EXISTS owner_linked_payment_accounts (
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  livemode BOOLEAN NOT NULL,
  parent_account_id TEXT NOT NULL,
  invitation_email TEXT NOT NULL,
  invitation_id TEXT UNIQUE,
  invitation_status TEXT NOT NULL DEFAULT 'creating'
    CHECK (invitation_status IN ('creating','unknown','pending','accepted','declined','cancelled')),
  linked_account_id TEXT,
  activation_status TEXT,
  gcash_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  encrypted_webhook_secret TEXT,
  webhook_id TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(owner_id,livemode),
  UNIQUE(parent_account_id,linked_account_id,livemode)
);
ALTER TABLE payment_gateway_attempts ADD COLUMN IF NOT EXISTS linked_account_id TEXT;
ALTER TABLE payment_gateway_attempts ADD COLUMN IF NOT EXISTS parent_account_id TEXT;
-- NULL identifies historical per-owner-key attempts. Never rewrite their payee.

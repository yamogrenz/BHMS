CREATE TABLE IF NOT EXISTS account_legal_acknowledgments (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_kind TEXT NOT NULL CHECK (document_kind IN ('privacy_notice','terms_of_use','owner_identity_verification')),
  document_version TEXT NOT NULL CHECK (length(document_version) BETWEEN 1 AND 80),
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL CHECK (source IN ('registration','invitation','account_settings','owner_onboarding')),
  PRIMARY KEY (user_id,document_kind,document_version)
);
-- Existing accounts have no acknowledgment until the user supplies one.
-- Repeated acknowledgments preserve the original timestamp; newer versions add rows.

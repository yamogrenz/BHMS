CREATE TABLE IF NOT EXISTS auth_proofs (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER,
  origin TEXT NOT NULL,
  session_id UUID REFERENCES auth_sessions(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  secret TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS auth_proofs_expiry_idx ON auth_proofs(expires_at);
CREATE TABLE IF NOT EXISTS auth_passkeys (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rp_id TEXT NOT NULL,
  user_handle TEXT NOT NULL,
  public_key BYTEA NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports JSONB NOT NULL DEFAULT '[]',
  name VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS auth_passkeys_user_idx ON auth_passkeys(user_id,rp_id);
ALTER TABLE auth_challenges ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE auth_challenges ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES auth_sessions(id) ON DELETE CASCADE;

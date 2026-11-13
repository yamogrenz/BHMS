-- Owner identity approval is separate from the approval of each property.
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_onboarding_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_application_status TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_application_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_review_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_submitted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_reviewed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_owner_application_status_check;
ALTER TABLE users ADD CONSTRAINT users_owner_application_status_check CHECK(owner_application_status IN ('draft','pending','changes_requested','approved','rejected'));
CREATE TABLE IF NOT EXISTS owner_email_verifications (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  challenge_hash TEXT NOT NULL, otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL, requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0, used_at TIMESTAMPTZ
);
-- Private normalized document bytes. They are never published in /uploads or images.
CREATE TABLE IF NOT EXISTS owner_application_documents (
  id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('government_id','authorization')),
  image_data BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(user_id,kind)
);
CREATE TABLE IF NOT EXISTS owner_application_events (
  id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL,reason TEXT,version INTEGER NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS owner_onboarding_mail (
  id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id BIGINT UNIQUE NOT NULL REFERENCES owner_application_events(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,body TEXT NOT NULL,sent_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS owner_onboarding_mail_due ON owner_onboarding_mail(next_attempt_at) WHERE sent_at IS NULL;

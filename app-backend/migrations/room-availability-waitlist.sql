-- Additive: existing rooms, bookings, leases and payments are unchanged.
CREATE TABLE IF NOT EXISTS room_availability_waitlist (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','notified','cancelled')),
  notification_key UUID NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tenant_id,room_id)
);
CREATE INDEX IF NOT EXISTS room_waitlist_pending ON room_availability_waitlist(next_attempt_at,id) WHERE status='waiting';
ALTER TABLE room_availability_waitlist ADD COLUMN IF NOT EXISTS last_error_code VARCHAR(64);
ALTER TABLE room_availability_waitlist ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;
ALTER TABLE room_availability_waitlist ADD COLUMN IF NOT EXISTS provider_id VARCHAR(128);

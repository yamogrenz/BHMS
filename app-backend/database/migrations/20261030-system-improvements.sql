ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS password_resets (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS account_notifications (
  id BIGSERIAL PRIMARY KEY, recipient_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL, kind VARCHAR(20) NOT NULL, record_id BIGINT NOT NULL,
  message TEXT NOT NULL, target JSONB NOT NULL, read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(recipient_id,event_key)
);
CREATE INDEX IF NOT EXISTS account_notifications_recipient ON account_notifications(recipient_id,created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS notification_snapshots (
  recipient_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  known JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS payment_audit_events (
  id BIGSERIAL PRIMARY KEY, payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL, action VARCHAR(40) NOT NULL,
  from_status TEXT, to_status TEXT, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE maintenance_request_events ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS payment_audit_payment ON payment_audit_events(payment_id,id);

-- History is preserved even if a future API accidentally attempts a hard deletion.
CREATE OR REPLACE FUNCTION preserve_payment_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Payment records must be preserved; use a documented review or refund' USING ERRCODE='23514';
END $$;
DROP TRIGGER IF EXISTS payments_preserve_history ON payments;
CREATE TRIGGER payments_preserve_history BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION preserve_payment_history();
CREATE OR REPLACE FUNCTION audit_payment_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO payment_audit_events(payment_id,actor_id,action,to_status,note)
      VALUES(NEW.id,NEW.reviewed_by,'submitted',NEW.payment_status,NEW.review_note);
  ELSIF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    INSERT INTO payment_audit_events(payment_id,actor_id,action,from_status,to_status,note)
      VALUES(NEW.id,NEW.reviewed_by,'status_changed',OLD.payment_status,NEW.payment_status,NEW.review_note);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS payments_status_audit ON payments;
CREATE TRIGGER payments_status_audit AFTER INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION audit_payment_status();

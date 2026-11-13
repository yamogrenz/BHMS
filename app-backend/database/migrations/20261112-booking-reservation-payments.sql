ALTER TABLE rooms ADD COLUMN IF NOT EXISTS reservation_fee_cents BIGINT NOT NULL DEFAULT 0 CHECK(reservation_fee_cents>=0);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS reservation_refund_policy TEXT NOT NULL DEFAULT 'refundable' CHECK(reservation_refund_policy IN ('refundable','non_refundable'));
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS reservation_policy_note TEXT NOT NULL DEFAULT '' CHECK(char_length(reservation_policy_note)<=500);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS reservation_hold_hours SMALLINT NOT NULL DEFAULT 24 CHECK(reservation_hold_hours BETWEEN 1 AND 72);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_fee_cents BIGINT NOT NULL DEFAULT 0 CHECK(reservation_fee_cents>=0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_refund_policy TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_policy_note TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_hold_hours SMALLINT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_terms_accepted_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_expires_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_review_due_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_state TEXT NOT NULL DEFAULT 'not_required' CHECK(reservation_state IN ('not_required','requested','unpaid','under_review','paid','expired','refund_review','refund_required','refunded','forfeited','cancelled'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_credit_cents BIGINT NOT NULL DEFAULT 0 CHECK(reservation_credit_cents>=0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_credit_month DATE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_escalated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_account_name TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_account_number TEXT;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK(status IN ('pending','awaiting_payment','payment_review','expired','confirmed','checked_in','completed','cancelled','rejected'));
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_for_check;
ALTER TABLE payments ADD CONSTRAINT payments_payment_for_check CHECK(payment_for IN ('rent','deposit','utility','other','reservation'));
CREATE UNIQUE INDEX IF NOT EXISTS one_live_reservation_payment ON payments(booking_id) WHERE payment_for='reservation' AND payment_status IN ('pending','paid');
CREATE INDEX IF NOT EXISTS booking_reservation_deadlines ON bookings(reservation_expires_at) WHERE status='awaiting_payment';
CREATE TABLE IF NOT EXISTS reservation_audit_events (
  id BIGSERIAL PRIMARY KEY,
  booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  payment_id BIGINT REFERENCES payments(id) ON DELETE RESTRICT,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Existing transient listings need an explicit nightly price; never reinterpret monthly rent.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS nightly_rate_cents BIGINT CHECK(nightly_rate_cents>0);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS check_in_time TIME NOT NULL DEFAULT '14:00';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS check_out_time TIME NOT NULL DEFAULT '12:00';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stay_type TEXT NOT NULL DEFAULT 'monthly' CHECK(stay_type IN ('monthly','transient'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS nightly_rate_cents BIGINT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stay_nights INTEGER;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stay_total_cents BIGINT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS check_in_time TIME;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS check_out_time TIME;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS transient_refund_cents BIGINT NOT NULL DEFAULT 0 CHECK(transient_refund_cents>=0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS transient_forfeit_cents BIGINT NOT NULL DEFAULT 0 CHECK(transient_forfeit_cents>=0);
ALTER TABLE bookings ADD CONSTRAINT transient_stay_snapshot CHECK(stay_type<>'transient' OR (move_out_date IS NOT NULL AND nightly_rate_cents IS NOT NULL AND stay_nights IS NOT NULL AND stay_total_cents IS NOT NULL AND check_in_time IS NOT NULL AND check_out_time IS NOT NULL AND move_out_date>move_in_date AND stay_nights=move_out_date-move_in_date AND nightly_rate_cents>0 AND stay_nights BETWEEN 1 AND 365 AND stay_total_cents=nightly_rate_cents*stay_nights AND reservation_fee_cents=nightly_rate_cents AND deposit_amount=0 AND length_of_stay_months IS NULL));
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_for_check;
ALTER TABLE payments ADD CONSTRAINT payments_payment_for_check CHECK(payment_for IN ('rent','deposit','utility','other','reservation','transient_balance'));
CREATE UNIQUE INDEX IF NOT EXISTS one_live_transient_balance ON payments(booking_id) WHERE payment_for='transient_balance' AND payment_status IN ('pending','paid');
CREATE INDEX IF NOT EXISTS transient_calendar ON bookings(room_id,move_in_date,move_out_date) WHERE stay_type='transient' AND status IN ('awaiting_payment','payment_review','confirmed','checked_in');

-- Keep existing issued documents immutable. New stay receipts show the stay total and balance.
CREATE OR REPLACE FUNCTION issue_payment_acknowledgment(payment_key BIGINT, is_historical BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  p payments%ROWTYPE; b bookings%ROWTYPE; r rooms%ROWTYPE; house boarding_houses%ROWTYPE;
  document_id BIGINT; doc_key TEXT; tenant_name TEXT; tenant_email TEXT; owner_name TEXT;
  billed NUMERIC; received NUMERIC; remaining NUMERIC; credit NUMERIC := 0;
  utility JSONB; period TEXT; confirmed TIMESTAMPTZ;
BEGIN
  SELECT * INTO p FROM payments WHERE id=payment_key;
  IF NOT FOUND OR p.gateway_livemode IS FALSE OR p.amount<=0 OR
    NOT (p.payment_status='paid' OR (is_historical AND p.payment_status='refunded' AND p.paid_at IS NOT NULL)) THEN RETURN; END IF;
  IF EXISTS(SELECT 1 FROM payment_acknowledgment_items WHERE payment_id=p.id) THEN RETURN; END IF;
  SELECT * INTO b FROM bookings WHERE id=p.booking_id;
  SELECT * INTO r FROM rooms WHERE id=b.room_id;
  SELECT * INTO house FROM boarding_houses WHERE id=r.boarding_house_id;
  SELECT COALESCE(NULLIF(trim(full_name),''),email),email INTO tenant_name,tenant_email FROM users WHERE id=b.tenant_id;
  SELECT COALESCE(NULLIF(trim(full_name),''),email) INTO owner_name FROM users WHERE id=house.owner_id;
  period := to_char(p.rent_month,'YYYY-MM');
  confirmed := COALESCE(p.paid_at,p.reviewed_at,p.created_at);
  IF b.stay_type='transient' AND p.payment_for IN ('reservation','transient_balance') THEN
    billed:=b.stay_total_cents/100.0;
    period:=to_char(b.move_in_date,'YYYY-MM-DD')||' to '||to_char(b.move_out_date,'YYYY-MM-DD')||' ('||b.stay_nights||' nights)';
  ELSIF p.payment_for='rent' AND period IS NOT NULL THEN
    SELECT monthly_rate INTO billed FROM leases WHERE booking_id=b.id ORDER BY id DESC LIMIT 1;
    IF to_char(b.reservation_credit_month,'YYYY-MM')=period THEN credit:=b.reservation_credit_cents/100.0; END IF;
  ELSIF p.payment_for='deposit' THEN billed:=b.deposit_amount;
  ELSIF p.payment_for='reservation' THEN billed:=b.reservation_fee_cents/100.0;
  ELSIF p.payment_for='utility' AND p.utility_charge_id IS NOT NULL THEN
    SELECT jsonb_build_object('electricity',electricity_cents/100.0,'water',water_cents/100.0),
      (electricity_cents+water_cents)/100.0 INTO utility,billed FROM room_utility_charges WHERE id=p.utility_charge_id;
  END IF;
  IF billed IS NOT NULL AND NOT is_historical THEN
    SELECT COALESCE(SUM(amount),0) INTO received FROM payments q WHERE q.booking_id=p.booking_id
      AND (CASE WHEN b.stay_type='transient' THEN q.payment_for IN ('reservation','transient_balance') ELSE q.payment_for=p.payment_for END) AND q.payment_status='paid' AND q.gateway_livemode IS DISTINCT FROM FALSE
      AND (p.payment_for NOT IN ('rent','utility') OR
        (p.payment_for='rent' AND q.rent_month IS NOT DISTINCT FROM p.rent_month) OR
        (p.payment_for='utility' AND q.utility_charge_id=p.utility_charge_id));
    remaining:=GREATEST(0,billed-credit-received);
  END IF;
  doc_key:=CASE WHEN p.receipt_group_id IS NULL THEN 'payment:'||p.id ELSE 'group:'||p.receipt_group_id END;
  INSERT INTO payment_acknowledgments(document_key,tenant_id,owner_id,issued_at,historical,party_snapshot)
    VALUES(doc_key,b.tenant_id,house.owner_id,NOW(),is_historical,
      jsonb_build_object('tenant',tenant_name,'tenantEmail',tenant_email,'owner',owner_name,
        'method',p.payment_method,'reference',COALESCE(p.reference_number,
          (SELECT reference_number FROM payments WHERE receipt_group_id=p.receipt_group_id AND reference_number IS NOT NULL ORDER BY id LIMIT 1)),
        'confirmedBy',(SELECT COALESCE(NULLIF(trim(full_name),''),email) FROM users WHERE id=p.reviewed_by)))
    ON CONFLICT(document_key) DO NOTHING;
  SELECT id INTO document_id FROM payment_acknowledgments WHERE document_key=doc_key
    AND tenant_id=b.tenant_id AND owner_id=house.owner_id;
  IF document_id IS NULL THEN RAISE EXCEPTION 'Receipt allocations must have the same tenant and owner'; END IF;
  INSERT INTO payment_acknowledgment_items(payment_id,acknowledgment_id,snapshot)
    VALUES(p.id,document_id,jsonb_build_object('paymentId',p.id,'bookingReference',b.booking_reference,
      'property',house.name,'room',r.room_number,'paymentFor',p.payment_for,'period',period,
      'amount',p.amount,'billed',billed,'remaining',remaining,'reservationCredit',credit,
      'utility',utility,'paidAt',confirmed,'confirmedAt',COALESCE(p.reviewed_at,confirmed)))
    ON CONFLICT(payment_id) DO NOTHING;
  IF NOT is_historical THEN
    INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      VALUES(b.tenant_id,'acknowledgment:'||document_id,'payment',p.id,
        'Payment confirmed. Your payment acknowledgment is ready.',jsonb_build_object('type','payment','recordId',p.id))
      ON CONFLICT(recipient_id,event_key) DO NOTHING;
  END IF;
END $$;

CREATE FUNCTION prevent_transient_monthly_lease() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM bookings WHERE id=NEW.booking_id AND stay_type='transient') THEN
  RAISE EXCEPTION 'Transient stays cannot create monthly leases' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transient_no_monthly_lease BEFORE INSERT OR UPDATE OF booking_id ON leases FOR EACH ROW EXECUTE FUNCTION prevent_transient_monthly_lease();

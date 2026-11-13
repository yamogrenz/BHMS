-- Acknowledgments are issued with the payment transaction, never from uploaded proof alone.
CREATE TABLE payment_acknowledgments (
  id BIGSERIAL PRIMARY KEY,
  document_key TEXT UNIQUE NOT NULL,
  tenant_id BIGINT NOT NULL,
  owner_id BIGINT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  historical BOOLEAN NOT NULL DEFAULT FALSE,
  party_snapshot JSONB NOT NULL
);
CREATE TABLE payment_acknowledgment_items (
  payment_id BIGINT PRIMARY KEY REFERENCES payments(id) ON DELETE RESTRICT,
  acknowledgment_id BIGINT NOT NULL REFERENCES payment_acknowledgments(id) ON DELETE RESTRICT,
  snapshot JSONB NOT NULL
);
CREATE INDEX payment_acknowledgments_tenant ON payment_acknowledgments(tenant_id,id);
CREATE INDEX payment_acknowledgments_owner ON payment_acknowledgments(owner_id,id);
CREATE INDEX payment_acknowledgment_document ON payment_acknowledgment_items(acknowledgment_id,payment_id);

CREATE FUNCTION issue_payment_acknowledgment(payment_key BIGINT, is_historical BOOLEAN DEFAULT FALSE)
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
  IF p.payment_for='rent' AND period IS NOT NULL THEN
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
      AND q.payment_for=p.payment_for AND q.payment_status='paid' AND q.gateway_livemode IS DISTINCT FROM FALSE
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

CREATE FUNCTION capture_payment_acknowledgment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.payment_status='paid' AND (TG_OP='INSERT' OR OLD.payment_status IS DISTINCT FROM 'paid') THEN
    PERFORM issue_payment_acknowledgment(NEW.id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_acknowledgment AFTER INSERT OR UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION capture_payment_acknowledgment();

-- Existing payments are clearly marked as historical: old balances cannot be reconstructed reliably.
DO $$ DECLARE item RECORD; BEGIN
  FOR item IN SELECT id FROM payments WHERE gateway_livemode IS DISTINCT FROM FALSE AND amount>0
    AND (payment_status='paid' OR (payment_status='refunded' AND paid_at IS NOT NULL)) ORDER BY id
  LOOP PERFORM issue_payment_acknowledgment(item.id,TRUE); END LOOP;
END $$;

CREATE FUNCTION preserve_issued_acknowledgment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Issued payment acknowledgments are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER acknowledgments_immutable BEFORE UPDATE OR DELETE ON payment_acknowledgments
  FOR EACH ROW EXECUTE FUNCTION preserve_issued_acknowledgment();
CREATE TRIGGER acknowledgment_items_immutable BEFORE UPDATE OR DELETE ON payment_acknowledgment_items
  FOR EACH ROW EXECUTE FUNCTION preserve_issued_acknowledgment();
CREATE FUNCTION preserve_acknowledged_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM payment_acknowledgment_items WHERE payment_id=OLD.id) AND
    (ROW(NEW.id,NEW.booking_id,NEW.amount,NEW.payment_for,NEW.payment_method,NEW.reference_number,NEW.rent_month,NEW.receipt_group_id,NEW.paid_at,NEW.gateway_livemode)
      IS DISTINCT FROM ROW(OLD.id,OLD.booking_id,OLD.amount,OLD.payment_for,OLD.payment_method,OLD.reference_number,OLD.rent_month,OLD.receipt_group_id,OLD.paid_at,OLD.gateway_livemode)
      OR NEW.payment_status NOT IN ('paid','refunded') OR (OLD.payment_status='refunded' AND NEW.payment_status<>'refunded')) THEN
    RAISE EXCEPTION 'Confirmed payment details are immutable; record a refund separately' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_acknowledgment_guard BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION preserve_acknowledged_payment();

-- Preserve existing agreements; new transient bookings use tenant-selected 24-hour days.
ALTER TABLE bookings ADD COLUMN tenant_scheduled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ADD CONSTRAINT tenant_transient_schedule CHECK(NOT tenant_scheduled OR (stay_type='transient' AND check_in_time IS NOT NULL AND check_out_time IS NOT NULL AND check_in_time=check_out_time AND stay_nights>=1 AND stay_nights=move_out_date-move_in_date));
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
    period:=to_char(b.move_in_date,'YYYY-MM-DD')||' '||to_char(b.check_in_time,'HH24:MI')||' to '||to_char(b.move_out_date,'YYYY-MM-DD')||' '||to_char(b.check_out_time,'HH24:MI')||' ('||b.stay_nights||CASE WHEN b.tenant_scheduled THEN ' days)' ELSE ' nights)' END;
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

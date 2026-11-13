CREATE OR REPLACE FUNCTION audit_payment_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor BIGINT;
BEGIN
  IF TG_OP='INSERT' THEN
    actor:=NEW.reviewed_by;
    IF actor IS NULL AND NEW.submitted_by_role='tenant' THEN
      SELECT tenant_id INTO actor FROM bookings WHERE id=NEW.booking_id;
    END IF;
    INSERT INTO payment_audit_events(payment_id,actor_id,action,to_status,note)
      VALUES(NEW.id,actor,'submitted',NEW.payment_status,NEW.review_note);
  ELSIF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    INSERT INTO payment_audit_events(payment_id,actor_id,action,from_status,to_status,note)
      VALUES(NEW.id,NEW.reviewed_by,'status_changed',OLD.payment_status,NEW.payment_status,NEW.review_note);
  END IF;
  RETURN NEW;
END $$;

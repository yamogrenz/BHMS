-- Keep public identifiers separate from immutable audit evidence. One record
-- can have many events, even after a room rename or a manager's departure.
CREATE FUNCTION team_record_key(e property_team_events) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE split_part(e.action, '_', 1)
    WHEN 'team' THEN 'CHAT:' || substring(e.record_reference FROM '^Team conversation ([0-9]+)$')
    WHEN 'visit' THEN 'VIS:' || coalesce(e.details->>'recordId', substring(e.record_reference FROM '^Visit ([0-9]+)$'))
    WHEN 'booking' THEN 'BK:' || coalesce(e.details->>'recordId', substring(e.record_reference FROM '^Booking ([0-9]+)$'))
    -- Room numbers may be reused. Keep the original label for unlinked history.
    WHEN 'room' THEN 'RM:' || (e.details->>'roomId')
    WHEN 'property' THEN 'PRP:' || e.property_id
    WHEN 'utility' THEN 'BILL:' || coalesce(e.details->>'recordId', substring(e.record_reference FROM '^Bill ([0-9]+)$'))
    WHEN 'payment' THEN 'PAY:' || e.record_reference
    WHEN 'maintenance' THEN 'MNT:' || e.record_reference
    WHEN 'lease' THEN 'LSE:' || e.record_reference
    WHEN 'review' THEN 'REV:' || e.record_reference
  END
$$;

CREATE TABLE property_team_record_refs (
  property_id bigint NOT NULL,
  record_key text NOT NULL,
  public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  short_code text GENERATED ALWAYS AS
    (split_part(record_key, ':', 1) || '-' || upper(left(public_id::text, 8))) STORED,
  PRIMARY KEY (property_id, record_key),
  UNIQUE (property_id, short_code)
);
CREATE TRIGGER team_reference_immutable BEFORE UPDATE OR DELETE ON property_team_record_refs
  FOR EACH ROW EXECUTE FUNCTION protect_system_log_events();

CREATE FUNCTION ensure_team_reference(house bigint, key_text text) RETURNS void
LANGUAGE plpgsql STRICT AS $$
BEGIN
  -- Reuse the existing mapping on concurrent sends. Retry a random UUID
  -- only when another record already owns the generated short code.
  FOR attempt IN 1..5 LOOP
    INSERT INTO property_team_record_refs(property_id, record_key)
      VALUES (house, key_text) ON CONFLICT DO NOTHING;
    IF FOUND OR EXISTS (SELECT FROM property_team_record_refs
      WHERE property_id=house AND record_key=key_text) THEN RETURN; END IF;
  END LOOP;
  RAISE EXCEPTION 'Could not allocate a unique team record reference';
END $$;

CREATE FUNCTION add_team_reference() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ensure_team_reference(NEW.property_id, team_record_key(NEW));
  RETURN NEW;
END $$;
CREATE TRIGGER team_reference_insert AFTER INSERT ON property_team_events
  FOR EACH ROW EXECUTE FUNCTION add_team_reference();

SELECT ensure_team_reference(property_id, record_key)
FROM (SELECT DISTINCT property_id, team_record_key(e) AS record_key FROM property_team_events e) history;

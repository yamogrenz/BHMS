-- Account-scoped change counters keep polling independent of history size.
CREATE TABLE dashboard_revisions (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (topic IN ('profiles','bookings','visits','payments','leases','properties','rooms','users','maintenance')),
  version BIGINT NOT NULL DEFAULT 1,
  PRIMARY KEY(user_id,topic)
);
CREATE FUNCTION touch_dashboard_revisions(recipients BIGINT[], topics TEXT[])
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dashboard_revisions(user_id,topic,version)
    SELECT DISTINCT u.id,t.topic,1 FROM users u CROSS JOIN unnest(topics) AS t(topic)
    WHERE u.id=ANY(recipients) ORDER BY u.id,t.topic
    ON CONFLICT(user_id,topic) DO UPDATE SET version=dashboard_revisions.version+1;
END $$;
CREATE FUNCTION capture_dashboard_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  before_row JSONB := CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  after_row JSONB := CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
  recipients BIGINT[]; topics TEXT[];
BEGIN
  IF TG_TABLE_NAME IN ('bookings','visit_requests','maintenance_requests') THEN
    recipients:=ARRAY(
      SELECT (before_row->>'tenant_id')::bigint UNION SELECT (after_row->>'tenant_id')::bigint
      UNION SELECT bh.owner_id FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE r.id IN ((before_row->>'room_id')::bigint,(after_row->>'room_id')::bigint)
    );
    topics:=CASE TG_TABLE_NAME WHEN 'bookings' THEN ARRAY['bookings','rooms','profiles']
      WHEN 'visit_requests' THEN ARRAY['visits','profiles'] ELSE ARRAY['maintenance','profiles'] END;
  ELSIF TG_TABLE_NAME='payments' THEN
    recipients:=ARRAY(SELECT b.tenant_id FROM bookings b WHERE b.id IN ((before_row->>'booking_id')::bigint,(after_row->>'booking_id')::bigint)
      UNION SELECT bh.owner_id FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE b.id IN ((before_row->>'booking_id')::bigint,(after_row->>'booking_id')::bigint));
    topics:=ARRAY['payments'];
  ELSIF TG_TABLE_NAME='leases' THEN
    recipients:=ARRAY(SELECT (before_row->>'tenant_id')::bigint UNION SELECT (after_row->>'tenant_id')::bigint
      UNION SELECT (before_row->>'owner_id')::bigint UNION SELECT (after_row->>'owner_id')::bigint);
    topics:=ARRAY['leases','rooms','payments'];
  ELSIF TG_TABLE_NAME='boarding_houses' THEN
    recipients:=ARRAY(SELECT (before_row->>'owner_id')::bigint UNION SELECT (after_row->>'owner_id')::bigint UNION SELECT id FROM users WHERE role='admin');
    topics:=ARRAY['properties','rooms'];
  ELSIF TG_TABLE_NAME='rooms' THEN
    recipients:=ARRAY(SELECT owner_id FROM boarding_houses WHERE id IN ((before_row->>'boarding_house_id')::bigint,(after_row->>'boarding_house_id')::bigint));
    topics:=ARRAY['rooms'];
  ELSIF TG_TABLE_NAME='images' THEN
    recipients:=ARRAY(SELECT (before_row->>'owner_id')::bigint UNION SELECT (after_row->>'owner_id')::bigint
      UNION SELECT bh.owner_id FROM boarding_houses bh WHERE bh.id IN ((before_row->>'property_id')::bigint,(after_row->>'property_id')::bigint)
      UNION SELECT bh.owner_id FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id IN ((before_row->>'room_id')::bigint,(after_row->>'room_id')::bigint));
    topics:=ARRAY['profiles','properties','rooms'];
  ELSIF TG_TABLE_NAME='users' THEN
    recipients:=ARRAY(SELECT u.id FROM users u WHERE u.id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint) OR u.role='admin'
      OR EXISTS(SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE (b.tenant_id=u.id AND bh.owner_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint))
        OR (bh.owner_id=u.id AND b.tenant_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint)))
      OR EXISTS(SELECT 1 FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE (v.tenant_id=u.id AND bh.owner_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint))
        OR (bh.owner_id=u.id AND v.tenant_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint)))
      OR EXISTS(SELECT 1 FROM maintenance_requests m JOIN rooms r ON r.id=m.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE (m.tenant_id=u.id AND bh.owner_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint))
        OR (bh.owner_id=u.id AND m.tenant_id IN ((before_row->>'id')::bigint,(after_row->>'id')::bigint))));
    topics:=ARRAY['profiles','users'];
  ELSIF TG_TABLE_NAME IN ('room_utility_charges','room_utility_bill_photos') THEN
    recipients:=ARRAY(SELECT ub.owner_id FROM room_utility_bills ub WHERE ub.id IN ((before_row->>'bill_id')::bigint,(after_row->>'bill_id')::bigint)
      UNION SELECT c.tenant_id FROM room_utility_charges c WHERE c.bill_id IN ((before_row->>'bill_id')::bigint,(after_row->>'bill_id')::bigint));
    topics:=ARRAY['payments'];
  ELSIF TG_TABLE_NAME='room_utility_bills' THEN
    recipients:=ARRAY(SELECT (before_row->>'owner_id')::bigint UNION SELECT (after_row->>'owner_id')::bigint);
    topics:=ARRAY['payments'];
  END IF;
  PERFORM touch_dashboard_revisions(recipients,topics);
  RETURN NULL;
END $$;
DO $$ DECLARE relation TEXT; BEGIN
  FOREACH relation IN ARRAY ARRAY['users','boarding_houses','rooms','bookings','visit_requests','payments','leases','maintenance_requests','images','room_utility_bills','room_utility_charges','room_utility_bill_photos'] LOOP
    EXECUTE format('CREATE TRIGGER dashboard_revision_change AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION capture_dashboard_revision()',relation);
  END LOOP;
END $$;
SELECT touch_dashboard_revisions(ARRAY(SELECT id FROM users),ARRAY['profiles','bookings','visits','payments','leases','properties','rooms','users','maintenance']);

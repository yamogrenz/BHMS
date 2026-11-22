-- Only structured, deliberately selected fields belong in the log viewer.
CREATE TABLE system_error_events (
  id BIGSERIAL PRIMARY KEY,
  event TEXT NOT NULL CHECK (event IN ('request_failed','auth_mail_failed','owner_mail_failed','reservation_worker_failed','permit_worker_failed','waitlist_worker_failed')),
  request_id UUID,
  method TEXT,
  endpoint TEXT,
  status SMALLINT CHECK (status BETWEEN 500 AND 599),
  duration_ms INTEGER CHECK (duration_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE system_log_access_events (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('logs_viewed','log_details_viewed')),
  log_tab TEXT NOT NULL CHECK (log_tab IN ('activity','security','errors')),
  target_event TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE lease_change_events (
  id BIGSERIAL PRIMARY KEY,
  lease_reference TEXT NOT NULL,
  actor_id BIGINT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('lease_updated','lease_ended')),
  changes JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX system_error_events_time ON system_error_events(created_at DESC,id DESC);
CREATE INDEX system_log_access_events_time ON system_log_access_events(created_at DESC,id DESC);
CREATE INDEX lease_change_events_time ON lease_change_events(created_at DESC,id DESC);
CREATE INDEX payment_audit_events_time ON payment_audit_events(created_at DESC,id DESC);
CREATE INDEX reservation_audit_events_time ON reservation_audit_events(created_at DESC,id DESC);
CREATE INDEX property_permit_events_time ON property_permit_events(created_at DESC,id DESC);
CREATE INDEX owner_application_events_time ON owner_application_events(created_at DESC,id DESC);
CREATE INDEX maintenance_request_events_time ON maintenance_request_events(created_at DESC,id DESC);
CREATE INDEX lease_lifecycle_events_time ON lease_lifecycle_events(created_at DESC,id DESC);

CREATE FUNCTION protect_system_log_events() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND TG_TABLE_NAME IN ('system_error_events','system_log_access_events')
     AND OLD.created_at < NOW()-INTERVAL '90 days' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'System log evidence cannot be changed' USING ERRCODE='23514';
END $$;
CREATE TRIGGER system_errors_protected BEFORE UPDATE OR DELETE ON system_error_events FOR EACH ROW EXECUTE FUNCTION protect_system_log_events();
CREATE TRIGGER system_log_access_protected BEFORE UPDATE OR DELETE ON system_log_access_events FOR EACH ROW EXECUTE FUNCTION protect_system_log_events();
CREATE TRIGGER lease_changes_protected BEFORE UPDATE OR DELETE ON lease_change_events FOR EACH ROW EXECUTE FUNCTION protect_system_log_events();

-- No notes, messages, evidence, image bytes, account/IP hashes, tokens or account numbers.
-- Existing audit tables stay the source of truth; this is not a duplicate history.
CREATE VIEW admin_system_log_entries AS
SELECT 'payment'::text AS source,e.id::text AS event_id,'activity'::text AS tab,'payments'::text AS category,
  e.created_at,e.actor_id,e.action::text,'success'::text AS result,p.public_reference::text AS record_reference,
  jsonb_strip_nulls(jsonb_build_object('Previous status',e.from_status,'New status',e.to_status)) AS details
FROM payment_audit_events e JOIN payments p ON p.id=e.payment_id
UNION ALL
SELECT 'reservation',e.id::text,'activity','reservations',e.created_at,e.actor_id,e.action,'success',b.booking_reference,
  '{}'::jsonb FROM reservation_audit_events e JOIN bookings b ON b.id=e.booking_id
UNION ALL
SELECT 'permit',e.id::text,'activity','permits',e.created_at,e.actor_id,e.action,'success',p.public_reference,
  '{}'::jsonb FROM property_permit_events e JOIN boarding_houses p ON p.id=e.property_id
UNION ALL
SELECT 'owner',e.id::text,'activity','owner_verification',e.created_at,e.actor_id,'owner_application_'||e.status,'success',u.public_id::text,
  jsonb_build_object('Application status',e.status,'Version',e.version) FROM owner_application_events e JOIN users u ON u.id=e.user_id
UNION ALL
SELECT 'maintenance',e.id::text,'activity','maintenance',e.created_at,e.actor_id,'maintenance_'||e.to_status,'success',m.public_reference,
  jsonb_strip_nulls(jsonb_build_object('Previous status',e.from_status,'New status',e.to_status))
  FROM maintenance_request_events e JOIN maintenance_requests m ON m.id=e.request_id
UNION ALL
SELECT 'lease',e.id::text,'activity','leases',e.created_at,e.actor_id,'lease_'||e.action,'success',e.lease_reference,
  '{}'::jsonb FROM lease_lifecycle_events e
UNION ALL
SELECT 'lease_change',e.id::text,'activity','leases',e.created_at,e.actor_id,e.action,'success',e.lease_reference,
  jsonb_strip_nulls(jsonb_build_object(
    'Monthly rent (PHP)',e.changes->'Monthly rent (PHP)',
    'Required deposit (PHP)',e.changes->'Required deposit (PHP)',
    'Occupants',e.changes->'Occupants','End date',e.changes->'End date',
    'Rent due schedule',e.changes->'Rent due schedule','First due date',e.changes->'First due date',
    'Status',e.changes->'Status','Lease notes',CASE WHEN e.changes ? 'Lease notes' THEN '{"changed":true}'::jsonb ELSE NULL END))
  FROM lease_change_events e
UNION ALL
SELECT 'auth',e.id::text,'security','authentication',e.created_at,e.user_id,e.event,
  CASE WHEN e.event IN ('login_failed','mfa_failed','password_change_code_failed') THEN 'failure' ELSE 'success' END,
  NULL::text,'{}'::jsonb FROM auth_events e
UNION ALL
SELECT 'access',e.id::text,'security','log_access',e.created_at,e.actor_id,e.action,'success',e.target_event,
  jsonb_build_object('Log tab',e.log_tab) FROM system_log_access_events e
UNION ALL
SELECT 'error',e.id::text,'errors','system',e.created_at,NULL::bigint,e.event,'failure',e.request_id::text,
  jsonb_strip_nulls(jsonb_build_object('Request ID',e.request_id,'Method',e.method,'Endpoint',e.endpoint,'HTTP status',e.status,'Duration (ms)',e.duration_ms)) FROM system_error_events e;

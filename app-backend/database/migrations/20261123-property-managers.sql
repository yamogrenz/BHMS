-- Ownership remains on boarding_houses.owner_id. Delegation never changes it.
CREATE TABLE property_manager_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE RESTRICT,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  permissions TEXT[] NOT NULL,
  access_expires_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '7 days',
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (email=lower(trim(email)))
);
CREATE TABLE property_memberships (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE RESTRICT,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  manager_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  invitation_id UUID NOT NULL REFERENCES property_manager_invitations(id) ON DELETE RESTRICT,
  permissions TEXT[] NOT NULL,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(property_id,manager_id),
  CHECK (owner_id<>manager_id)
);
CREATE INDEX property_memberships_manager ON property_memberships(manager_id,property_id) WHERE revoked_at IS NULL;
CREATE INDEX property_manager_invites_property ON property_manager_invitations(property_id,created_at DESC);
CREATE INDEX property_manager_invites_email ON property_manager_invitations(email,created_at DESC) WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE TABLE property_team_events (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL,
  actor_id BIGINT NOT NULL,
  subject_id BIGINT,
  action TEXT NOT NULL CHECK(action IN ('manager_invited','invitation_revoked','manager_joined','permissions_changed','manager_revoked','room_updated','booking_accepted','booking_declined','visit_approved','visit_declined','maintenance_updated','team_message_sent')),
  record_reference TEXT,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX property_team_events_time ON property_team_events(created_at DESC,id DESC);
CREATE INDEX property_team_events_property ON property_team_events(property_id,id DESC);
CREATE TRIGGER property_team_evidence BEFORE UPDATE OR DELETE ON property_team_events FOR EACH ROW EXECUTE FUNCTION protect_system_log_events();
CREATE TABLE property_team_threads (
  id BIGSERIAL PRIMARY KEY,
  property_id BIGINT NOT NULL REFERENCES boarding_houses(id) ON DELETE RESTRICT,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(property_id,tenant_id)
);
CREATE TABLE property_team_messages (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES property_team_threads(id) ON DELETE RESTRICT,
  actor_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX property_team_messages_thread ON property_team_messages(thread_id,id DESC);
-- Retain the existing log definition and add delegation evidence, without editing history.
DO $$ DECLARE previous TEXT; BEGIN
  SELECT pg_get_viewdef('admin_system_log_entries'::regclass,true) INTO previous;
  EXECUTE 'CREATE OR REPLACE VIEW admin_system_log_entries AS ' || rtrim(previous,E';\n ') ||
    ' UNION ALL SELECT ''property_team''::text,id::text,''activity''::text,''property_management''::text,created_at,actor_id,action,''success''::text,COALESCE(record_reference,''Property ''||property_id::text),details FROM property_team_events';
END $$;

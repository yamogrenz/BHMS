CREATE TABLE IF NOT EXISTS maintenance_requests (
  id BIGSERIAL PRIMARY KEY,
  lease_id BIGINT NOT NULL REFERENCES leases(id) ON DELETE RESTRICT,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_request_id UUID NOT NULL,
  title VARCHAR(120) NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 120),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 10 AND 2000),
  category VARCHAR(24) NOT NULL CHECK (category IN ('plumbing','electrical','appliance','structural','pest','cleaning','other')),
  priority VARCHAR(12) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','resolved','declined','cancelled')),
  owner_response TEXT NOT NULL DEFAULT '' CHECK (length(owner_response)<=1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>0),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS maintenance_tenant_created ON maintenance_requests(tenant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS maintenance_room_status ON maintenance_requests(room_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS maintenance_request_events (
  id BIGSERIAL PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES maintenance_requests(id) ON DELETE RESTRICT,
  actor_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(12) NOT NULL CHECK (actor_role IN ('tenant','owner')),
  from_status VARCHAR(16),
  to_status VARCHAR(16) NOT NULL CHECK (to_status IN ('pending','in_progress','resolved','declined','cancelled')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS maintenance_events_request ON maintenance_request_events(request_id,id);

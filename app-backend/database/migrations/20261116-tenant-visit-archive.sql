-- Personal visibility state; archiving never removes the owner's visit record.
ALTER TABLE visit_requests ADD COLUMN IF NOT EXISTS tenant_archived_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS visit_requests_tenant_archive_idx ON visit_requests(tenant_id,tenant_archived_at);

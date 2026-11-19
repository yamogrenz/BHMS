-- Personal inbox visibility only. Booking, lease and financial history remain intact.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tenant_archived_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS bookings_tenant_archive_idx ON bookings(tenant_id, tenant_archived_at);

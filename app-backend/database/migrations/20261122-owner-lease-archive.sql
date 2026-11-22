-- Personal visibility is separate from the agreement and its billing status.
CREATE TABLE owner_lease_archives (
  lease_id BIGINT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  archived_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (lease_id, owner_id)
);
CREATE INDEX owner_lease_archives_owner ON owner_lease_archives(owner_id, lease_id);

-- Deliberately no cascading references: evidence survives exceptional deletion.
CREATE TABLE lease_lifecycle_events (
  id BIGSERIAL PRIMARY KEY,
  lease_id BIGINT NOT NULL,
  lease_reference TEXT NOT NULL,
  booking_id BIGINT NOT NULL,
  owner_id BIGINT NOT NULL,
  actor_id BIGINT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('archived','restored','reactivated','deleted')),
  reason TEXT NOT NULL DEFAULT '',
  review_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX lease_lifecycle_events_lease ON lease_lifecycle_events(lease_id, id DESC);
CREATE FUNCTION protect_lease_lifecycle_events() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Lease lifecycle evidence must be preserved' USING ERRCODE='23514';
END $$;
CREATE TRIGGER lease_lifecycle_events_immutable BEFORE UPDATE OR DELETE ON lease_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION protect_lease_lifecycle_events();

CREATE FUNCTION owner_lease_archive_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM touch_dashboard_revisions(ARRAY[COALESCE(NEW.owner_id,OLD.owner_id)],ARRAY['leases']);
  RETURN NULL;
END $$;
CREATE TRIGGER owner_lease_archive_changed AFTER INSERT OR DELETE ON owner_lease_archives
  FOR EACH ROW EXECUTE FUNCTION owner_lease_archive_revision();

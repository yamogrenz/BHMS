-- Bookmarks belong to the tenant, and never reserve capacity or block deletion.
CREATE TABLE IF NOT EXISTS tenant_saved_rooms (
  tenant_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, room_id)
);
CREATE INDEX IF NOT EXISTS tenant_saved_rooms_room_idx ON tenant_saved_rooms(room_id);

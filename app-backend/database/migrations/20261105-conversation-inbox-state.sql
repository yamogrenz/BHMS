-- Keep existing IDs and messages. The legacy tenant_id/owner_id columns are
-- participant slots; same-role conversations store the lower/higher user ID.
CREATE TABLE IF NOT EXISTS chat_inbox_state (
  conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  archived_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_through_id BIGINT NOT NULL DEFAULT 0 CHECK (deleted_through_id >= 0),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_inbox_state_user ON chat_inbox_state(user_id, conversation_id);

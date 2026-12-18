-- Existing messaging access included writing. Preserve it for memberships and outstanding invites.
UPDATE property_memberships SET permissions=array_append(permissions,'reply_messages')
WHERE 'messages'=ANY(permissions) AND NOT ('reply_messages'=ANY(permissions));
UPDATE property_manager_invitations SET permissions=array_append(permissions,'reply_messages')
WHERE 'messages'=ANY(permissions) AND NOT ('reply_messages'=ANY(permissions))
  AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>NOW();

ALTER TABLE property_team_threads
  ADD COLUMN handler_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN resolved_at TIMESTAMPTZ,
  ADD COLUMN typing_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN typing_until TIMESTAMPTZ;

-- Kept out of public message history, quotes, reactions, notifications and read counts.
CREATE TABLE property_team_notes (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES property_team_threads(id) ON DELETE CASCADE,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX property_team_notes_thread ON property_team_notes(thread_id,id DESC);

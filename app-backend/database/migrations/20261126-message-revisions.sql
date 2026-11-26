ALTER TABLE chat_messages
  ADD COLUMN message_revision INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN edited_at TIMESTAMPTZ,
  ADD COLUMN unsent_at TIMESTAMPTZ;

ALTER TABLE support_messages
  ADD COLUMN message_revision INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN edited_at TIMESTAMPTZ,
  ADD COLUMN unsent_at TIMESTAMPTZ;

ALTER TABLE property_team_messages
  ADD COLUMN message_revision INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN edited_at TIMESTAMPTZ,
  ADD COLUMN unsent_at TIMESTAMPTZ;

CREATE INDEX chat_message_revisions ON chat_messages(conversation_id, id) WHERE message_revision>0;
CREATE INDEX property_team_message_revisions ON property_team_messages(thread_id, id) WHERE message_revision>0;

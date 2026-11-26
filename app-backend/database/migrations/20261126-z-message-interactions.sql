ALTER TABLE chat_messages
  ADD COLUMN message_reactions JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN reply_to_id BIGINT REFERENCES chat_messages(id) ON DELETE SET NULL;

ALTER TABLE support_messages
  ADD COLUMN message_reactions JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN reply_to_id BIGINT REFERENCES support_messages(id) ON DELETE SET NULL;

ALTER TABLE property_team_messages
  ADD COLUMN message_reactions JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN reply_to_id BIGINT REFERENCES property_team_messages(id) ON DELETE SET NULL;

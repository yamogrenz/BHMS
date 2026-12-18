ALTER TABLE chat_messages
  ADD COLUMN record_context JSONB;
ALTER TABLE property_team_messages
  ADD COLUMN record_context JSONB;

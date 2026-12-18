-- One retry key per listing message. Keep room context even after a listing changes.
ALTER TABLE property_team_messages
  ADD COLUMN inquiry_key UUID,
  ADD COLUMN inquiry_room TEXT;
CREATE UNIQUE INDEX property_team_inquiry_once
  ON property_team_messages(thread_id, actor_id, inquiry_key) WHERE inquiry_key IS NOT NULL;

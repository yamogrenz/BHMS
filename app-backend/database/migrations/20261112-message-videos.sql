-- Video files are private; only the metadata and message references live in SQL.
CREATE TABLE IF NOT EXISTS message_video_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('chat','support')),
  storage_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK(mime_type IN ('video/mp4','video/webm')),
  size_bytes INTEGER NOT NULL CHECK(size_bytes > 0 AND size_bytes <= 20971520),
  duration_seconds DOUBLE PRECISION NOT NULL CHECK(duration_seconds > 0 AND duration_seconds <= 30),
  chat_message_id BIGINT UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
  support_message_id BIGINT UNIQUE REFERENCES support_messages(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(num_nonnulls(chat_message_id,support_message_id)<=1),
  CHECK((chat_message_id IS NULL OR scope='chat') AND (support_message_id IS NULL OR scope='support'))
);
CREATE INDEX IF NOT EXISTS message_video_uploads_owner_pending ON message_video_uploads(owner_id,created_at)
  WHERE chat_message_id IS NULL AND support_message_id IS NULL;

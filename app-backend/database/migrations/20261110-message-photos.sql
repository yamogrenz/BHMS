-- Photos stay inside the authenticated conversation, never in public uploads.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='chat_messages'::regclass AND conname='chat_messages_photos_check') THEN
    ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_photos_check
      CHECK (jsonb_typeof(photos)='array' AND jsonb_array_length(photos)<=3);
  END IF;
END $$;

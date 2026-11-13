-- Personal admin inbox preferences; ticket and message history stays intact.
ALTER TABLE support_reads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE support_reads ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

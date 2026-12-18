-- Existing records have no session fingerprint. Keep them intact and individually addressable.
ALTER TABLE system_log_access_events ADD COLUMN session_fingerprint text;
CREATE UNIQUE INDEX system_log_tab_per_session
  ON system_log_access_events(actor_id, log_tab, session_fingerprint)
  WHERE action='logs_viewed' AND session_fingerprint IS NOT NULL;

-- Retain every existing source and classify authorization failures consistently.
DO $$ DECLARE previous text; BEGIN
  SELECT pg_get_viewdef('admin_system_log_entries'::regclass,true) INTO previous;
  EXECUTE 'CREATE OR REPLACE VIEW admin_system_log_entries AS
    SELECT source,event_id,tab,category,created_at,actor_id,action,
      CASE WHEN source=''auth'' AND action=''log_access_denied'' THEN ''failure'' ELSE result END AS result,
      record_reference,details FROM (' || rtrim(previous,E';\n ') || ') events';
END $$;

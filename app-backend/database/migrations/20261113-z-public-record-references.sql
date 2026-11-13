-- Random display references complement ownership checks; internal keys and URLs stay intact.
CREATE FUNCTION new_record_reference(prefix TEXT) RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT prefix || '-' || upper(substring(replace(gen_random_uuid()::text,'-',''),1,24));
$$;
CREATE FUNCTION preserve_public_record_reference() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.public_reference IS DISTINCT FROM NEW.public_reference THEN
    RAISE EXCEPTION 'Public record references cannot be changed' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE record RECORD;
BEGIN
  FOR record IN SELECT * FROM (VALUES
    ('payments','PAY'),('leases','LSE'),('maintenance_requests','MNT'),
    ('support_tickets','SUP'),('boarding_houses','PRP'),('rooms','ROM'),('visit_requests','VIS')
  ) AS references_list(table_name,prefix)
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN public_reference TEXT',record.table_name);
    EXECUTE format('UPDATE %I SET public_reference=new_record_reference(%L)',record.table_name,record.prefix);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN public_reference SET DEFAULT new_record_reference(%L)',record.table_name,record.prefix);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN public_reference SET NOT NULL',record.table_name);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK(public_reference ~ %L)',record.table_name,record.table_name||'_public_reference_format','^'||record.prefix||'-[A-F0-9]{24}$');
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I(public_reference)',record.table_name||'_public_reference_unique',record.table_name);
    EXECUTE format('CREATE TRIGGER public_reference_immutable BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION preserve_public_record_reference()',record.table_name);
  END LOOP;
END $$;

-- Refresh generated link labels, preserving user messages and issued financial snapshots.
UPDATE support_tickets t SET related_label=regexp_replace(t.related_label,'^Payment #[0-9]+',p.public_reference)
  FROM payments p WHERE t.related_type='payment' AND t.related_id=p.id AND t.related_label ~ '^Payment #[0-9]+';
UPDATE support_tickets t SET related_label=regexp_replace(t.related_label,'^Lease #[0-9]+',l.public_reference)
  FROM leases l WHERE t.related_type='lease' AND t.related_id=l.id AND t.related_label ~ '^Lease #[0-9]+';
UPDATE account_notifications n SET message=regexp_replace(n.message,'^SUP-[0-9]+:',t.public_reference||':')
  FROM support_tickets t WHERE n.kind='support' AND n.record_id=t.id AND n.message ~ '^SUP-[0-9]+:';

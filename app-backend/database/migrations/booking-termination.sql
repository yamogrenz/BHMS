-- Run once against an existing BHMS database before using owner cancellations.
-- No booking, lease, payment, or room-capacity rows are removed or rewritten.
BEGIN;
DO $$
DECLARE status_check RECORD;
BEGIN
  FOR status_check IN
    SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid='public.leases'::regclass AND c.contype='c'
      AND c.conkey=ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid='public.leases'::regclass AND attname='status')]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.leases DROP CONSTRAINT %I',status_check.conname);
  END LOOP;
END $$;
ALTER TABLE public.leases ADD CONSTRAINT leases_status_check
  CHECK(status IN ('active','ended','cancelled','terminated'));
COMMIT;

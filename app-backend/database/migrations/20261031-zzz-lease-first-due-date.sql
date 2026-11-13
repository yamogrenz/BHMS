ALTER TABLE leases ADD COLUMN IF NOT EXISTS rent_due_date DATE;
ALTER TABLE leases DROP CONSTRAINT IF EXISTS leases_rent_due_timing_check;
ALTER TABLE leases ADD CONSTRAINT leases_rent_due_timing_check
  CHECK (rent_due_timing IN ('lease_start','after_first_month','custom','month_start','month_end'));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='leases'::regclass AND conname='leases_custom_due_date_check') THEN
    ALTER TABLE leases ADD CONSTRAINT leases_custom_due_date_check CHECK (
      (rent_due_timing='custom' AND rent_due_date IS NOT NULL AND rent_due_date>=start_date)
      OR (rent_due_timing<>'custom' AND rent_due_date IS NULL)
    );
  END IF;
END $$;

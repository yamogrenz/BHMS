-- Preserve anniversary billing for existing and booking-created leases.
ALTER TABLE leases ADD COLUMN IF NOT EXISTS rent_due_timing TEXT NOT NULL DEFAULT 'lease_start';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'leases'::regclass AND conname = 'leases_rent_due_timing_check') THEN
    ALTER TABLE leases ADD CONSTRAINT leases_rent_due_timing_check
      CHECK (rent_due_timing IN ('lease_start', 'month_start', 'month_end'));
  END IF;
END $$;

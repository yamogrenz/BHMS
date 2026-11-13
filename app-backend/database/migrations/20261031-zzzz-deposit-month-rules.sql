-- Preserve non-standard historical amounts as legacy agreements, not invented month rules.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS deposit_months SMALLINT CHECK (deposit_months IN (0,1,2));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_months SMALLINT CHECK (deposit_months IN (0,1,2));
UPDATE rooms SET deposit_months=CASE WHEN security_deposit=0 THEN 0
  WHEN monthly_rate>0 AND security_deposit=monthly_rate THEN 1
  WHEN monthly_rate>0 AND security_deposit=monthly_rate*2 THEN 2 ELSE NULL END
  WHERE deposit_months IS NULL;
UPDATE bookings SET deposit_months=CASE WHEN deposit_amount=0 THEN 0
  WHEN monthly_rate>0 AND deposit_amount=monthly_rate THEN 1
  WHEN monthly_rate>0 AND deposit_amount=monthly_rate*2 THEN 2 ELSE NULL END
  WHERE deposit_months IS NULL;
ALTER TABLE rooms ALTER COLUMN deposit_months SET DEFAULT 0;
ALTER TABLE bookings ALTER COLUMN deposit_months SET DEFAULT 0;

ALTER TABLE boarding_houses
  ADD COLUMN IF NOT EXISTS bank_name varchar(100),
  ADD COLUMN IF NOT EXISTS bank_account_name varchar(120),
  ADD COLUMN IF NOT EXISTS bank_account_number varchar(34),
  ADD COLUMN IF NOT EXISTS cash_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS preferred_payment_method varchar(20) NOT NULL DEFAULT 'cash';
UPDATE boarding_houses SET preferred_payment_method='gcash' WHERE NULLIF(trim(gcash_account_name),'') IS NOT NULL AND NULLIF(trim(gcash_number),'') IS NOT NULL;
ALTER TABLE boarding_houses ADD CONSTRAINT receiving_bank_complete CHECK (
  (bank_name IS NULL AND bank_account_name IS NULL AND bank_account_number IS NULL) OR
  (length(trim(bank_name)) BETWEEN 2 AND 100 AND length(trim(bank_account_name)) BETWEEN 2 AND 120 AND bank_account_number ~ '^[0-9]{6,34}$' AND bank_name IS NOT NULL AND bank_account_name IS NOT NULL AND bank_account_number IS NOT NULL)
);
ALTER TABLE boarding_houses ADD CONSTRAINT receiving_preferred_valid CHECK (
  (preferred_payment_method='cash' AND cash_enabled) OR
  (preferred_payment_method='gcash' AND NULLIF(trim(gcash_account_name),'') IS NOT NULL AND NULLIF(trim(gcash_number),'') IS NOT NULL) OR
  (preferred_payment_method='bank_transfer' AND bank_name IS NOT NULL AND bank_account_name IS NOT NULL AND bank_account_number IS NOT NULL)
);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS bank_name varchar(100), ADD COLUMN IF NOT EXISTS bank_account_name varchar(120), ADD COLUMN IF NOT EXISTS bank_account_number varchar(34);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_receiving_accounts jsonb;
-- Preserve the previously accepted GCash destination. Never guess historic bank details.
UPDATE bookings SET reservation_receiving_accounts=jsonb_build_object('gcash_account_name',reservation_account_name,'gcash_number',reservation_account_number,'cash_enabled',true,'preferred_payment_method',CASE WHEN reservation_account_number IS NOT NULL AND reservation_account_name IS NOT NULL THEN 'gcash' ELSE 'cash' END)
WHERE reservation_receiving_accounts IS NULL AND reservation_expires_at IS NOT NULL;

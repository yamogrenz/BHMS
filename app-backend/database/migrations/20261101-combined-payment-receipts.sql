-- One uploaded receipt may cover several rent/utility allocations for one receiving account.
-- Existing per-bill rows remain the source of truth for balances, reports and audit history.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_group_id UUID;
CREATE INDEX IF NOT EXISTS payments_receipt_group ON payments(receipt_group_id)
  WHERE receipt_group_id IS NOT NULL;

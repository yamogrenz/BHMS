-- Owner-recorded utility payments settle the same invoice as tenant receipts.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS utility_payment_kind;
ALTER TABLE payments ADD CONSTRAINT utility_payment_kind CHECK (
  utility_charge_id IS NULL OR (payment_for='utility' AND rent_month IS NOT NULL
    AND submitted_by_role IN ('tenant','owner','admin') AND payment_provider IS NULL)
);

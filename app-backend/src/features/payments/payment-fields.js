const columns = `p.id,to_jsonb(p)->>'public_reference' AS public_reference,p.booking_id,to_jsonb(p)->>'utility_charge_id' AS utility_charge_id,to_jsonb(p)->>'receipt_group_id' AS receipt_group_id,p.amount,p.payment_for,p.payment_method,p.reference_number,
  p.payment_status,p.paid_at,p.created_at,p.submitted_by_role,
  to_char(p.rent_month,'YYYY-MM') AS rent_month,p.gcash_account_name,p.gcash_number,to_jsonb(p)->>'bank_name' AS bank_name,to_jsonb(p)->>'bank_account_name' AS bank_account_name,to_jsonb(p)->>'bank_account_number' AS bank_account_number,p.review_note,p.reviewed_at,
  p.payment_provider,p.provider_session_id,p.provider_payment_id,p.gateway_livemode,
  (SELECT a.id FROM payment_gateway_attempts a WHERE a.payment_id=p.id) AS gateway_attempt_id`;
const joins = `FROM payments p JOIN bookings b ON b.id=p.booking_id
  JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=b.tenant_id`;
const details = `r.room_number,r.id AS room_id,bh.id AS boarding_house_id,bh.name AS boarding_house_name,b.booking_reference,to_jsonb(b)->>'stay_type' AS stay_type,
  COALESCE(NULLIF(TRIM(u.full_name),''),u.email) AS tenant_name,u.email AS tenant_email,u.profile_image AS tenant_profile_image`;
const positiveId = value => ['string','number'].includes(typeof value) && /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
const cents = value => ['string','number'].includes(typeof value) && /^\d{1,10}(\.\d{1,2})?$/.test(String(value)) ? Math.round(Number(value) * 100) : NaN;
module.exports = { columns, joins, details, positiveId, cents };

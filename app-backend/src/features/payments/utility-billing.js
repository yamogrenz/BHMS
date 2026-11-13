const { cents } = require('./payment-fields');

// Work in integer centavos. Rotate water's remainder so even very small bills
// do not leave a tenant with a zero charge while charging another twice.
function splitUtilities(electricity, water, count) {
  const electric = cents(electricity),
    waterTotal = cents(water);
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isSafeInteger(electric) ||
    !Number.isSafeInteger(waterTotal) ||
    electric + waterTotal < count ||
    electric + waterTotal > 999999999999
  ) {
    throw new Error('Enter valid totals of at least one centavo per active tenant.');
  }
  const electricRemainder = electric % count,
    waterRemainder = waterTotal % count;
  return Array.from({ length: count }, (_, index) => ({
    electricity_cents: Math.floor(electric / count) + (index < electricRemainder ? 1 : 0),
    water_cents:
      Math.floor(waterTotal / count) +
      ((index - electricRemainder + count) % count < waterRemainder ? 1 : 0),
  }));
}
// Pending bookings, invitations, future move-ins and move-out day are excluded.
const currentTenantsSql = `SELECT DISTINCT ON (l.tenant_id) l.tenant_id,l.id AS lease_id,l.booking_id,
  COALESCE(NULLIF(TRIM(u.full_name),''),u.email) AS tenant_name
  FROM leases l JOIN bookings b ON b.id=l.booking_id JOIN users u ON u.id=l.tenant_id
  WHERE l.room_id=$1 AND l.status='active' AND b.status IN ('confirmed','checked_in')
  AND l.start_date<=(NOW() AT TIME ZONE 'Asia/Manila')::date
  AND (l.end_date IS NULL OR l.end_date>(NOW() AT TIME ZONE 'Asia/Manila')::date)
  ORDER BY l.tenant_id,l.start_date DESC,l.id DESC`;
module.exports = { splitUtilities, currentTenantsSql };

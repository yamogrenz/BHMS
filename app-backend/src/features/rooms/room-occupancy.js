// Aggregate before joining room photos so each leased occupant is counted once.
// Active and invited leases reserve capacity, including confirmed upcoming move-ins. Exclude
// stale active lease rows whose bookings were cancelled/rejected/completed.
const occupancyJoin = `LEFT JOIN LATERAL (
  SELECT COALESCE(SUM(b.number_of_occupants), 0)::integer AS leased_occupants,
    (SELECT COALESCE(SUM(h.number_of_occupants),0)::integer FROM bookings h WHERE h.room_id=r.id
      AND (h.status='payment_review' OR (h.status='awaiting_payment' AND (to_jsonb(h)->>'reservation_expires_at')::timestamptz>NOW()))) AS held_occupants
  FROM leases l JOIN bookings b ON b.id = l.booking_id AND b.room_id = l.room_id
  WHERE l.room_id = r.id AND l.status IN ('active', 'pending_verification')
    AND b.status IN ('confirmed', 'checked_in')
) occupancy ON TRUE`;

const occupancyFields = `COALESCE(occupancy.leased_occupants, 0) AS leased_occupants,
  COALESCE(occupancy.held_occupants,0) AS held_occupants,
  CASE WHEN r.room_type='transient' THEN r.capacity ELSE GREATEST(r.capacity - COALESCE(occupancy.leased_occupants, 0) - COALESCE(occupancy.held_occupants,0), 0) END AS available_slots`;

module.exports = { occupancyJoin, occupancyFields };

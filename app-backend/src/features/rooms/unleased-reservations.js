// Normally accepting a booking creates its lease in the same transaction.
// Protect accepted legacy reservations that do not yet have a counted lease,
// without reserving capacity for requests that are still pending review.
// Call only after taking the room inventory lock, then read in a fresh statement.
module.exports = async function unleasedReservationSlots(client, roomId, startDate, endDate) {
  const result = await client.query(`SELECT COALESCE(SUM(b.number_of_occupants),0)::integer AS reserved_occupants
    FROM bookings b WHERE b.room_id=$1 AND b.status IN ('confirmed','checked_in')
    AND b.move_in_date < COALESCE($3::date,'infinity')
    AND COALESCE(b.move_out_date,'infinity') > $2::date
    AND NOT EXISTS (SELECT 1 FROM leases l WHERE l.booking_id=b.id AND l.room_id=b.room_id
      AND l.status IN ('active','pending_verification'))`, [roomId, startDate, endDate ?? null]);
  const value = result.rows[0]?.reserved_occupants;
  return value !== null && value !== undefined && Number.isSafeInteger(Number(value)) && Number(value) >= 0
    ? Number(value) : null;
};

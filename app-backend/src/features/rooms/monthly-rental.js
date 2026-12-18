const { fail } = require('../property-team/access');

function rentalMode(room) {
  return room.whole_room_capacity ? 'entire_room' : 'per_slot';
}

// The editor submits a physical limit for a private room and a slot count
// for shared rentals. Inventory, billing and reports use rentable units.
function monthlyCapacity(body, room) {
  const type = body.roomType ?? room?.room_type;
  const mode = body.rentalMode === undefined
    ? (room ? rentalMode(room) : type === 'studio' ? 'entire_room' : 'per_slot')
    : body.rentalMode;
  if (!['per_slot', 'entire_room'].includes(mode)) {
    throw fail(400, 'Choose Entire room or Shared by slot.');
  }
  const defaultLimit = room?.whole_room_capacity ?? room?.capacity ?? (type === 'double' ? 2 : 1);
  const limit = body.capacity === undefined ? defaultLimit : body.capacity;
  if (!['string', 'number'].includes(typeof limit) || !Number.isSafeInteger(Number(limit)) ||
      Number(limit) < 1 || Number(limit) > 32767) {
    throw Object.assign(fail(400, 'Enter a positive whole number for capacity.'), { field: 'capacity' });
  }
  return mode === 'entire_room'
    ? { capacity: 1, wholeRoomCapacity: Number(limit) }
    : { capacity: Number(limit), wholeRoomCapacity: null };
}

// The caller holds the room lock. Pending requests already quote a rental
// mode, even though they do not hold inventory yet.
async function checkRentalChange(client, room, next) {
  if ((room.whole_room_capacity ?? null) === next.wholeRoomCapacity) return;
  const commitments = await client.query(
    `SELECT 1 FROM bookings WHERE room_id=$1
       AND status IN ('pending','awaiting_payment','payment_review','confirmed','checked_in')
     UNION ALL SELECT 1 FROM leases WHERE room_id=$1
       AND status IN ('active','pending_verification') LIMIT 1`,
    [room.id],
  );
  if (commitments.rowCount) {
    throw fail(409, 'Resolve open requests and reservations and finish existing leases before changing the rental setup or private room limit. Agree on new terms with the tenant first.');
  }
}

module.exports = { rentalMode, monthlyCapacity, checkRentalChange };

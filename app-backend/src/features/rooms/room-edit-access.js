const { access, fail } = require('../property-team/access');

// Lock inventory before checking the grant, in the same order as booking changes.
async function roomEditAccess(client, roomId, user, allowDelegation) {
  const room = (await client.query(
    `SELECT r.*, bh.owner_id, bh.status AS property_status
     FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id
     WHERE r.id=$1 FOR UPDATE OF r`,
    [roomId],
  )).rows[0];
  if (!room) throw fail(404, 'Room not found.');
  if (user.role === 'admin' || (user.role === 'owner' && Number(room.owner_id) === Number(user.sub))) {
    return { room, delegated: false };
  }
  if (!allowDelegation) throw fail(403, 'Not your room.');
  await access(client, room.boarding_house_id, user, 'edit_rooms_full', true);
  return { room, delegated: true };
}

async function withRoomEdit(db, roomId, user, allowDelegation, edit) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await edit(client, await roomEditAccess(client, roomId, user, allowDelegation));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { roomEditAccess, withRoomEdit };

const {eligibleSql}=require('../features/properties/permit-compliance');
const db = require('../config/database');

function idParam(value) {
  if (!['string','number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isAdmin(user) {
  return user.role === 'admin';
}

async function isHouseOwner(user, houseId) {
  if (isAdmin(user)) return true;
  const result = await db.query('SELECT 1 FROM boarding_houses WHERE id = $1 AND owner_id = $2', [
    houseId,
    user.sub,
  ]);
  return result.rowCount > 0;
}

async function getRoomWithOwner(roomId) {
  const result = await db.query(
    `SELECT r.*, bh.owner_id, bh.status AS boarding_house_status,COALESCE((to_jsonb(bh)->>'owner_deactivated')::boolean,FALSE) AS property_owner_deactivated,${eligibleSql()} AS permit_current,
       (SELECT public_id FROM users WHERE id=bh.owner_id) AS owner_public_id
     FROM rooms r JOIN boarding_houses bh ON bh.id = r.boarding_house_id
     WHERE r.id = $1`,
    [roomId],
  );
  return result.rows[0];
}

async function getBookingWithAccess(bookingId) {
  const result = await db.query(
    `SELECT b.*, bh.owner_id,
       (SELECT public_id FROM users WHERE id=b.tenant_id) AS tenant_public_id,
       (SELECT public_id FROM users WHERE id=bh.owner_id) AS owner_public_id
     FROM bookings b
     JOIN rooms r ON r.id = b.room_id
     JOIN boarding_houses bh ON bh.id = r.boarding_house_id
     WHERE b.id = $1`,
    [bookingId],
  );
  return result.rows[0];
}

function canAccessBooking(user, booking) {
  return (
    isAdmin(user) ||
    Number(booking.tenant_id) === Number(user.sub) ||
    Number(booking.owner_id) === Number(user.sub)
  );
}

module.exports = {
  db,
  idParam,
  isAdmin,
  isHouseOwner,
  getRoomWithOwner,
  getBookingWithAccess,
  canAccessBooking,
};

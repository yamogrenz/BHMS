const {publicRoomSql,validVisibility,publicationCondition}=require('./room-visibility');
const { roomSettings, fail } = require('../bookings/transient-stays');
const { ownerActiveSql } = require('../properties/property-availability');
async function update(client, existing, b) {
  const s = roomSettings(b, existing);
  const number = String(b.roomNumber ?? existing.room_number ?? '').trim();
  if (!number || number.length > 50 ||
      !['available', 'occupied', 'maintenance', 'unavailable'].includes(b.status ?? existing.status)) {
    throw fail('Choose a room number and valid status.');
  }
  if (
    (
      await client.query(
        "SELECT 1 FROM bookings WHERE room_id=$1 AND stay_type='transient' AND status IN ('awaiting_payment','payment_review','confirmed','checked_in') AND number_of_occupants>$2 LIMIT 1",
        [existing.id, s.capacity],
      )
    ).rowCount
  )
    throw fail(
      'Maximum guests cannot be below an accepted stay. Keep the current capacity.',
      409,
    );
  if ((b.roomType && b.roomType !== 'transient') || existing.room_type !== 'transient') {
    if (
      (
        await client.query(
          "SELECT 1 FROM bookings WHERE room_id=$1 AND status IN ('pending','awaiting_payment','payment_review','confirmed','checked_in') UNION ALL SELECT 1 FROM leases WHERE room_id=$1 AND status IN ('active','pending_verification') LIMIT 1",
          [existing.id],
        )
      ).rowCount
    )
      throw fail(
        'Keep this room type while it has active stays or requests. Create another listing instead.',
        409,
      );
    if (b.roomType && b.roomType !== 'transient')
      throw fail('Use a separate monthly listing for this room.', 409);
  }
  const result = (
    await client.query(
      `UPDATE rooms SET room_number=$2,room_type='transient',whole_room_capacity=NULL,description=$3,monthly_rate=0,security_deposit=0,deposit_months=0,capacity=$4,status=$5,nightly_rate_cents=$6,check_in_time=$7,check_out_time=$8,reservation_fee_cents=$6,reservation_refund_policy=$9,reservation_policy_note=$10,reservation_hold_hours=$11${b.isPublic!==undefined?',is_public=$12':''} WHERE id=$1${publicationCondition(b.isPublic)} RETURNING *`,
      [
        existing.id,
        number,
        b.description ?? existing.description,
        s.capacity,
        b.status ?? existing.status,
        s.rate,
        s.checkIn,
        s.checkOut,
        s.policy,
        s.note,
        s.hours,
        ...(b.isPublic!==undefined?[b.isPublic]:[]),
      ],
    )
  ).rows[0];
  return result;
}
async function save(req, res, db) {
  let client;
  try {
    if(!validVisibility(req.body))throw fail('Choose Public or Hidden for room visibility.');
    const b = req.body,
      s = roomSettings(b),
      houseId = b.boardingHouseId,
      number = String(b.roomNumber ?? '').trim();
    if (
      !number ||
      number.length > 50 ||
      !['available', 'occupied', 'maintenance', 'unavailable'].includes(
        b.status ?? 'available',
      )
    )
      throw fail('Choose a room number and valid status.');
    client = await db.connect();
    await client.query('BEGIN');
    // Match the booking lifecycle lock order: inventory first, then property.
    const house = (
      await client.query('SELECT id,status,owner_id FROM boarding_houses WHERE id=$1 FOR SHARE', [
        houseId,
      ])
    ).rows[0];
    const delegated = req.query?.delegated === '1';
    if (delegated) await require('../property-team/full-management').manager(client, houseId, req.user, true);
    if (
      !house ||
      house.status !== 'approved' ||
      (!delegated && req.user.role !== 'admin' && Number(house.owner_id) !== Number(req.user.sub))
    )
      throw fail('Choose one of your approved properties.', 403);
    const result = (
        await client.query(
          `INSERT INTO rooms(boarding_house_id,room_number,room_type,description,monthly_rate,security_deposit,deposit_months,capacity,status,nightly_rate_cents,check_in_time,check_out_time,reservation_fee_cents,reservation_refund_policy,reservation_policy_note,reservation_hold_hours,is_public) VALUES($1,$2,'transient',$3,0,0,0,$4,'available',$5,$6,$7,$5,$8,$9,$10,FALSE) RETURNING *`,
          [
            houseId,
            number,
            b.description || null,
            s.capacity,
            s.rate,
            s.checkIn,
            s.checkOut,
            s.policy,
            s.note,
            s.hours,
          ],
        )
      ).rows[0];
    if (delegated) await require('../property-team/access').event(client, houseId, req.user.sub, 'room_created',
      null, 'Room ' + number, { roomId: result.id, roomNumber: number });
    await client.query('COMMIT');
    res.status(201).json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || (error.code === '23505' ? 409 : 500)).json({
      message: error.status
        ? error.message
        : error.code === '23505'
          ? 'This property already has that room number.'
          : 'Could not save this transient room.',
      ...(error.code === '23505' ? { code: 'DUPLICATE_ROOM_NUMBER' } : {}),
    });
  } finally {
    client?.release();
  }
}
function availability(db) {
  return async (req, res) => {
    try {
      const { available } = require('../bookings/transient-stays');
      const stay = require('../bookings/transient-schedule').schedule(
          req.query.checkIn,
          req.query.arrivalTime,
          req.query.stayDays,
        ),
        count = stay.days;
      const room = (
        await db.query(
          `SELECT r.* FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1 AND r.room_type='transient' AND r.status='available' AND bh.status='approved' AND ${ownerActiveSql()} AND ${publicRoomSql()}`,
          [req.params.id],
        )
      ).rows[0];
      if (!room) throw fail('Room not found.', 404);
      const s = roomSettings({}, room);
      res.set('Cache-Control', 'no-store').json({
        available: await available(db, room.id, stay.start, stay.end, 0, stay.time, stay.time),
        days: count,
        departureDate: stay.end,
        arrivalTime: stay.time,
        nightlyRateCents: s.rate,
        totalCents: s.rate * count,
        reservationDepositCents: s.rate,
        maxGuests: s.capacity,
      });
    } catch (error) {
      res
        .status(error.status || 400)
        .json({ message: error.status ? error.message : 'Could not check these dates.' });
    }
  };
}
module.exports = { save, update, availability };

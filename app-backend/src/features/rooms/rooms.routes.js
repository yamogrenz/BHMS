const {publicRoomSql,validVisibility,publicationCondition,roomPhotoRequired}=require('./room-visibility');
const { ownerActiveSql }=require('../properties/property-availability');
const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db, idParam, isHouseOwner } = require('../../shared/http-helpers');
const { withRoomEdit } = require('./room-edit-access');
const { fail, event } = require('../property-team/access');
const router = express.Router();
const { cents } = require('../payments/payment-fields');
const { validDepositMonths, depositAmount } = require('./deposit-rules');
router.use(require('./saved-rooms.routes.js')(db));
router.use(require('./waitlist.routes.js')(db));
const { occupancyJoin, occupancyFields } = require('./room-occupancy');
const {wakeWaitlistWorkers}=require('./room-waitlist');
const duplicateRoomNumber = (error) => error.code === '23505' && error.constraint === 'rooms_boarding_house_id_room_number_key';
const roomNumberConflict = (res) => res.status(409).json({ code: 'DUPLICATE_ROOM_NUMBER', field: 'roomNumber', message: 'This property already has a room with that room number. Choose a different room number or edit the existing room.' });

router.get('/', async (req, res) => {
  const { boardingHouseId, limit, offset, q, roomType, barangay, maxPrice, pricePeriod, availability } = req.query;
  if (boardingHouseId !== undefined && !idParam(boardingHouseId))
    return res.status(400).json({ message: 'Choose a valid property.' });
  const pageSize = limit === undefined ? null : idParam(limit);
  if ((limit !== undefined && (!pageSize || pageSize > 100)) ||
      (offset !== undefined && (!pageSize || (offset !== '0' && !idParam(offset)))) ||
      [q, roomType, barangay].some(value => value !== undefined && (typeof value !== 'string' || value.length > 120)) ||
      (maxPrice !== undefined && (typeof maxPrice !== 'string' || !Number.isSafeInteger(cents(maxPrice)) || cents(maxPrice) < 0)) ||
      (pricePeriod !== undefined && !['day','month'].includes(pricePeriod)) ||
      (availability !== undefined && !['open','browsable'].includes(availability)))
    return res.status(400).json({ message: 'Choose valid room filters and page size.' });

  const values = [];
  const bind = value => '$' + values.push(value);
  const filters = ["bh.status='approved'", ownerActiveSql(), publicRoomSql(),
    "(r.room_type IS DISTINCT FROM 'transient' OR COALESCE((to_jsonb(r)->>'nightly_rate_cents')::bigint,0)>0)"];
  const nightly = "COALESCE((to_jsonb(r)->>'nightly_rate_cents')::bigint,0)";
  if (boardingHouseId) filters.push(`r.boarding_house_id=${bind(boardingHouseId)}`);
  if (roomType?.trim()) filters.push(`r.room_type=${bind(roomType.trim().toLowerCase())}`);
  if (barangay?.trim()) filters.push(`lower(regexp_replace(btrim(bh.barangay),'[[:space:]]+',' ','g'))=${bind(barangay.trim().replace(/\s+/g, ' ').toLowerCase())}`);
  if (q?.trim()) filters.push(`strpos(lower(concat_ws(' ',r.room_number,r.room_type,bh.name,r.description,
    concat_ws(', ',NULLIF(btrim(bh.address_line),''),NULLIF(btrim(bh.barangay),''),NULLIF(btrim(bh.municipality),''),NULLIF(btrim(bh.province),'')))),${bind(q.trim().toLowerCase())})>0`);
  if (pricePeriod) filters.push(pricePeriod === 'day' ? "r.room_type='transient'" : "r.room_type IS DISTINCT FROM 'transient'");
  if (maxPrice !== undefined) filters.push(`(CASE WHEN r.room_type='transient' THEN ${nightly} ELSE r.monthly_rate*100 END)<=${bind(cents(maxPrice))}`);
  const slots = '(r.capacity-COALESCE(occupancy.leased_occupants,0)-COALESCE(occupancy.held_occupants,0))';
  if (availability === 'open') filters.push(`r.status='available' AND (r.room_type='transient' OR ${slots}>0)`);
  if (availability === 'browsable') filters.push(`(r.status='available' OR (r.status='occupied' AND r.room_type IS DISTINCT FROM 'transient' AND ${slots}<=0))`);
  const page = pageSize ? `LIMIT ${bind(pageSize)} OFFSET ${bind(Number(offset ?? 0))}` : '';

  try {
    const r = await db.query(
      `WITH room_page AS (
         SELECT r.*, ${occupancyFields}, bh.name AS boarding_house_name, bh.rules AS property_rules, bh.owner_id,
                (SELECT public_id FROM users WHERE id=bh.owner_id) AS owner_public_id,
                bh.address_line, bh.barangay, bh.municipality, bh.province
         FROM rooms r
         JOIN boarding_houses bh ON bh.id=r.boarding_house_id
         ${occupancyJoin}
         WHERE ${filters.join(' AND ')}
         ORDER BY r.monthly_rate,r.id ${page}
       )
       SELECT room_page.*, ARRAY(
         SELECT i.file_url FROM images i
         WHERE i.room_id=room_page.id AND i.image_type='room' AND i.file_url IS NOT NULL
         ORDER BY i.created_at DESC,i.id DESC
       ) AS image_urls
       FROM room_page ORDER BY monthly_rate,id`,
      values,
    );
    res.json(r.rows);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

// Owner inventory, including rooms in properties pending public approval.
router.get('/mine', authenticateToken, authorize('rooms:create_own'), async (req, res) => {
  try {
    const result = await db.query(
      `SELECT r.*, ${occupancyFields}, bh.name AS boarding_house_name,
              ${require('../property-team/record-activity').managerActivity('room')},
              (SELECT COALESCE(array_agg(a.name ORDER BY a.name), ARRAY[]::text[])
               FROM boarding_house_amenities bha JOIN amenities a ON a.id = bha.amenity_id
               WHERE bha.boarding_house_id = r.boarding_house_id) AS property_amenities,
              COALESCE(
                array_agg(i.file_url ORDER BY i.created_at DESC, i.id DESC)
                  FILTER (WHERE i.file_url IS NOT NULL),
                ARRAY[]::text[]
              ) AS image_urls
       FROM rooms r
       JOIN boarding_houses bh ON bh.id = r.boarding_house_id
       ${occupancyJoin}
       LEFT JOIN images i ON i.room_id = r.id AND i.image_type = 'room'
       WHERE bh.owner_id = $1
       GROUP BY r.id, bh.id, bh.name, occupancy.leased_occupants,occupancy.held_occupants
       ORDER BY bh.name, r.room_number`,
      [req.user.sub],
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid room id.' });
  try {
    const r = await db.query(
      `SELECT r.*, ${occupancyFields} FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id ${occupancyJoin} WHERE r.id=$1 AND bh.status='approved' AND ${ownerActiveSql()} AND ${publicRoomSql()} AND (r.room_type IS DISTINCT FROM 'transient' OR COALESCE((to_jsonb(r)->>'nightly_rate_cents')::bigint,0)>0)`,
      [id],
    );
    if (!r.rowCount) return res.status(404).json({ message: 'Room not found.' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});
router.post('/', authenticateToken, authorize('rooms:create_own'), async (req, res) => {
  if(!validVisibility(req.body))return res.status(400).json({message:'Choose Public or Hidden for room visibility.',field:'isPublic'});
  // Photos are uploaded against an existing room ID. Publication is a separate update.
  if (req.body.isPublic === true) return roomPhotoRequired(res);
  if(req.body.roomType==='transient')return require('./transient-rooms').save(req,res,db);
  const {
    boardingHouseId,
    roomNumber: inputRoomNumber,
    roomType = 'standard',
    description,
    monthlyRate,
    depositMonths = 0,
    capacity = 1,
    genderPreference = 'any',
    isFurnished = false,
    status = 'available',
  } = req.body;
  const roomNumber = typeof inputRoomNumber === 'string' || typeof inputRoomNumber === 'number' ? String(inputRoomNumber).trim() : '';
  if (!boardingHouseId || !roomNumber || monthlyRate === undefined)
    return res
      .status(400)
      .json({ message: 'boardingHouseId, roomNumber, and monthlyRate are required.' });
  if (roomNumber.length > 50) return res.status(400).json({ message: 'Room number must be 50 characters or fewer.', field: 'roomNumber' });
  if (!validDepositMonths(depositMonths) || !Number.isFinite(depositAmount(monthlyRate,depositMonths)))
    return res.status(400).json({ message: 'Select None, 1 Month or 2 Months and enter a valid monthly rent.', field: 'depositMonths' });
  let reservation;try{reservation=require('../bookings/reservation-rules').settings(req.body);}catch(error){return res.status(400).json({message:error.message});}
  const fixedCapacity = roomType === 'single' ? 1 : roomType === 'double' ? 2 : null;
  if (!['string','number'].includes(typeof capacity) || String(capacity).trim() === '' || !Number.isSafeInteger(Number(capacity)) || Number(capacity) < 1)
    return res.status(400).json({ message: 'Capacity must be a whole number of at least 1.', field: 'capacity' });
  if (fixedCapacity !== null && req.body.capacity !== undefined && Number(capacity) !== fixedCapacity)
    return res.status(400).json({ message: `${roomType === 'single' ? 'Single' : 'Double'} rooms have a fixed capacity of ${fixedCapacity}.`, field: 'capacity' });
  let client;
  try {
    if (req.query?.delegated === '1') {
      client = await db.connect();
      await client.query('BEGIN');
      await require('../property-team/full-management').manager(client, boardingHouseId, req.user, true);
    } else if (!(await isHouseOwner(req.user, boardingHouseId)))
      return res.status(403).json({ message: 'Not your boarding house.' });
    const r = await (client ?? db).query(
      `INSERT INTO rooms(boarding_house_id,room_number,room_type,description,monthly_rate,security_deposit,capacity,gender_preference,is_furnished,status,deposit_months,is_public${req.body.reservationFee!==undefined?',reservation_fee_cents,reservation_refund_policy,reservation_policy_note,reservation_hold_hours':''}) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,FALSE${req.body.reservationFee!==undefined?',$12,$13,$14,$15':''} FROM boarding_houses WHERE id=$1 AND status='approved' FOR SHARE RETURNING *`,
      [
        boardingHouseId,
        roomNumber,
        roomType,
        description || null,
        monthlyRate,
        depositAmount(monthlyRate,depositMonths),
        fixedCapacity ?? Number(capacity),
        genderPreference,
        isFurnished,
        status,
        Number(depositMonths),
        ...(req.body.reservationFee!==undefined?[reservation.fee,reservation.policy,reservation.note,reservation.hours]:[]),
      ],
    );
    if (!r.rowCount) {
      if (client) await client.query('ROLLBACK');
      return res.status(403).json({
        message: 'This property must be approved by an admin before rooms can be added.',
      });
    }
    if (client) {
      await event(client, boardingHouseId, req.user.sub, 'room_created', null, 'Room ' + roomNumber,
        { roomId: r.rows[0].id, roomNumber });
      await client.query('COMMIT');
    }
    res.status(201).json(r.rows[0]);
  } catch (e) {
    if (client) await client.query('ROLLBACK');
    if (e.status) return res.status(e.status).json({ message: e.message });
    if (duplicateRoomNumber(e)) return roomNumberConflict(res);
    res.status(500).json({ message: 'Could not add the room. Please try again.' });
  } finally { client?.release(); }
});
router.put('/:id', authenticateToken, authorize('rooms:update_own'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid room id.' });
  try {
    const updated = await withRoomEdit(db, id, req.user, req.query.delegated === '1', async (client, { room, delegated }) => {
      const result = await updateRoom(client, room, req.body);
      if (result && delegated) await event(client, room.boarding_house_id, req.user.sub, 'room_updated', null,
        'Room ' + result.room_number, { roomId: room.id, roomNumber: result.room_number });
      return result;
    });
    if (!updated) {
      if (req.body.isPublic === true) return roomPhotoRequired(res);
      return res.status(404).json({ message: 'Room not found.' });
    }
    res.json(updated);
    wakeWaitlistWorkers();
  } catch (error) {
    if (duplicateRoomNumber(error)) return roomNumberConflict(res);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not save the room. Please try again.', ...(error.field && { field: error.field }) });
  }
});
async function updateRoom(client, room, body) {
  const b = { ...body };
  if (!validVisibility(b)) throw Object.assign(fail(400, 'Choose Public or Hidden for room visibility.'), { field: 'isPublic' });
  if (b.description !== undefined && (typeof b.description !== 'string' || b.description.length > 4000))
    throw fail(400, 'Keep room descriptions within 4,000 characters.');
  if (room.room_type === 'transient' || b.roomType === 'transient') {
    if (room.property_status !== 'approved') throw fail(403, 'Choose one of your approved properties.');
    return require('./transient-rooms').update(client, room, b);
  }
  if (b.capacity !== undefined) {
    const capacity = Number(b.capacity);
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 32767)
      throw fail(400, 'Enter a positive whole number for room capacity.');
    if (capacity < Number(room.capacity)) {
      const { rows: [occupancy] } = await client.query(
        `SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`, [room.id]);
      if (capacity < occupancy.leased_occupants + occupancy.held_occupants)
        throw fail(409, 'Capacity cannot be lower than the slots held by leases and reservations.');
    }
  }
  if (b.roomType !== undefined && !['standard','deluxe','single','double','bedspace','studio','shared'].includes(b.roomType))
    throw fail(400, 'Choose a valid room type.');
  if (b.status !== undefined && !['available','occupied','maintenance','unavailable'].includes(b.status))
    throw fail(400, 'Choose a valid room status.');
  let reservation;try{reservation=require('../bookings/reservation-rules').settings(b,room);}catch(error){throw fail(400, error.message);}
  const reservationUpdate=['reservationFee','reservationRefundPolicy','reservationPolicyNote','reservationHoldHours'].some(key=>b[key]!==undefined);
  if (b.depositMonths !== undefined && !validDepositMonths(b.depositMonths))
    throw Object.assign(fail(400, 'Select None, 1 Month or 2 Months.'), { field: 'depositMonths' });
  if (b.monthlyRate !== undefined && !Number.isSafeInteger(cents(b.monthlyRate)))
    throw Object.assign(fail(400, 'Enter a valid monthly rent.'), { field: 'monthlyRate' });
  const effectiveMonths = b.depositMonths ?? room.deposit_months;
  if (effectiveMonths != null && !Number.isFinite(depositAmount(b.monthlyRate ?? room.monthly_rate,effectiveMonths)))
    throw Object.assign(fail(400, 'The calculated deposit exceeds the allowed amount.'), { field: 'depositMonths' });
  if (b.roomNumber !== undefined) {
    if (!['string', 'number'].includes(typeof b.roomNumber) || !String(b.roomNumber).trim() || String(b.roomNumber).trim().length > 50) throw Object.assign(fail(400, 'Enter a room number between 1 and 50 characters.'), { field: 'roomNumber' });
    b.roomNumber = String(b.roomNumber).trim();
  }
  const r = await client.query(
    `UPDATE rooms SET room_number=COALESCE($1,room_number),room_type=COALESCE($2,room_type),description=COALESCE($3,description),monthly_rate=COALESCE($4,monthly_rate),security_deposit=CASE WHEN COALESCE($11::smallint,deposit_months) IS NOT NULL THEN COALESCE($4::numeric,monthly_rate)*COALESCE($11::smallint,deposit_months) ELSE COALESCE($5::numeric,security_deposit) END,capacity=COALESCE($6,capacity),gender_preference=COALESCE($7,gender_preference),is_furnished=COALESCE($8,is_furnished),status=COALESCE($9,status),deposit_months=COALESCE($11::smallint,deposit_months)${reservationUpdate?",reservation_fee_cents=$12,reservation_refund_policy=$13,reservation_policy_note=$14,reservation_hold_hours=$15":""}${b.isPublic!==undefined?`,is_public=$${reservationUpdate?16:12}`:""} WHERE id=$10${publicationCondition(b.isPublic)} RETURNING *`,
    [
      b.roomNumber,
      b.roomType,
      b.description,
      b.monthlyRate,
      null,
      b.capacity,
      b.genderPreference,
      b.isFurnished,
      b.status,
      room.id,
      b.depositMonths === undefined ? null : Number(b.depositMonths),
      ...(reservationUpdate?[reservation.fee,reservation.policy,reservation.note,reservation.hours]:[]),
      ...(b.isPublic!==undefined?[b.isPublic]:[]),
    ],
  );
  return r.rows[0];
}
router.use(require('./room-deletion.routes')(db));
router.get('/:id/availability',require('./transient-rooms').availability(db));
module.exports = router;

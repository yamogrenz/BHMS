const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db, isAdmin } = require('../../shared/http-helpers');
const { randomBytes } = require('node:crypto');
const { cents, positiveId } = require('../payments/payment-fields');
const { manilaToday } = require('../payments/rent-reminders');
const { validDate, withBilling } = require('./lease-billing');
const { utilityReceiptJoin } = require('./lease-settlement');
const { rentDueTimings, validRentSchedule } = require('./rent-schedule');
const { validDepositMonths, depositAmount: calculateDeposit } = require('../rooms/deposit-rules');
const { hashPassword } = require('../../shared/passwords');
const { lockEmail, issueInvitation, deliverInvitation, rateLimit } = require('../invitations/invitation-mail');
const { occupancyJoin, occupancyFields } = require('../rooms/room-occupancy');
const unleasedReservationSlots = require('../rooms/unleased-reservations');
const {wakeWaitlistWorkers}=require('../rooms/room-waitlist');
const { notifyLeaseEdit, notifyLeaseEnd } = require('./lease-edit-notification');
const { access, event } = require('../property-team/access');
const { scope } = require('../property-team/full-management');
const router = express.Router();
const editVersion = "md5(jsonb_build_array(l.status,l.start_date,l.end_date,l.monthly_rate,l.rent_due_timing,l.rent_due_date,b.deposit_amount,b.deposit_months,b.number_of_occupants,b.notes)::text)";
// Date-only values must not shift a day when serialized in a different timezone.
const leaseSelect = `SELECT l.*,to_char(l.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_date,${require('../bookings/reservation-rules').creditSelect},
  to_char(l.end_date, 'YYYY-MM-DD') AS end_date,r.room_number,r.room_type,r.capacity,r.boarding_house_id,
  bh.name AS boarding_house_name,bh.address_line,bh.barangay,bh.municipality,bh.province,
  bh.rules AS property_rules,
  COALESCE(NULLIF(TRIM(u.full_name), ''), u.email) AS tenant_name,
  u.email AS tenant_email,u.phone_number AS tenant_phone,u.account_status AS tenant_account_status,
  u.profile_image AS tenant_profile_image,u.public_id AS tenant_public_id,
  (SELECT public_id FROM users WHERE id=l.owner_id) AS owner_public_id,
  (SELECT i.delivery_status FROM tenant_lease_invitations i WHERE i.lease_id=l.id ORDER BY i.created_at DESC,i.id DESC LIMIT 1) AS invitation_delivery_status,
  b.booking_reference,b.status AS booking_status,b.number_of_occupants,b.whole_room_capacity,
  b.length_of_stay_months,b.primary_purpose,b.house_rules_accepted,b.deposit_amount,b.deposit_months,b.notes,
  ${editVersion} AS edit_version,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('rent_month',to_char(p.rent_month,'YYYY-MM'),
    'amount',p.amount,'payment_status',p.payment_status,'gateway_livemode',p.gateway_livemode))
    FROM payments p WHERE p.booking_id=l.booking_id AND p.payment_for='rent'
    AND p.gateway_livemode IS DISTINCT FROM FALSE
    AND p.payment_status IN ('paid','pending')),'[]'::jsonb) AS rent_payments,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount_cents',c.electricity_cents+c.water_cents,
    'status',receipt.payment_status)) FROM room_utility_charges c
    ${utilityReceiptJoin}
    WHERE c.booking_id=l.booking_id AND c.tenant_id=l.tenant_id),'[]'::jsonb) AS utility_charges,
  EXISTS(SELECT 1 FROM payments p WHERE p.booking_id=l.booking_id AND p.payment_for='rent'
    AND p.rent_month IS NULL AND p.payment_status IN ('paid','pending')
    AND p.gateway_livemode IS DISTINCT FROM FALSE) AS has_unallocated_payments
  FROM leases l JOIN rooms r ON r.id=l.room_id
  JOIN boarding_houses bh ON bh.id=r.boarding_house_id
  JOIN users u ON u.id=l.tenant_id JOIN bookings b ON b.id=l.booking_id`;
router.use(require('./lease-invitations')(db,leaseSelect));
router.use(require('./lease-lifecycle')(db));

router.get('/', authenticateToken, async (req, res) => {
  try {
    const scoped = isAdmin(req.user) ? '' : req.user.role === 'owner'
      ? ' WHERE bh.owner_id=$1' : ' WHERE l.tenant_id=$1';
    const selection = req.user.role === 'owner' ? leaseSelect.replace('SELECT l.*', `SELECT
      ${require('../property-team/record-activity').managerActivity('lease')},
      (SELECT a.archived_at FROM owner_lease_archives a WHERE a.lease_id=l.id AND a.owner_id=$1) AS owner_archived_at,
      COALESCE((SELECT jsonb_agg(e ORDER BY e.id DESC) FROM (
        SELECT ev.id,ev.action,ev.created_at,ev.actor_id,u.full_name AS actor_name
        FROM lease_lifecycle_events ev LEFT JOIN users u ON u.id=ev.actor_id
        WHERE ev.lease_id=l.id AND ev.owner_id=$1 ORDER BY ev.id DESC LIMIT 30
      ) e),'[]'::jsonb) AS owner_lifecycle_history,l.*`) : leaseSelect;
    res.set('Cache-Control', 'no-store').json((await db.query(`${selection}${scoped} ORDER BY l.created_at DESC`,
      isAdmin(req.user) ? [] : [req.user.sub])).rows.map(lease => withBilling(lease)));
  } catch (error) {
    res.status(500).json({ message: 'Could not load leases.' });
  }
});

router.get('/management/:id', authenticateToken, async (req, res, next) => {
  try {
    const grant = await scope(db, req, false);
    if (!grant || !positiveId(req.params.id)) return res.status(400).json({ message: 'Choose a lease and property.' });
    const { rows } = await db.query(leaseSelect + ' WHERE bh.id=$1 AND l.id=$2', [grant.id,req.params.id]);
    if (!rows.length) return res.status(404).json({ message: 'Lease not found in this property.' });
    res.set('Cache-Control','no-store').json(withBilling(rows[0]));
  } catch (error) { next(error); }
});

router.get('/properties/:propertyId/rooms', authenticateToken, async (req, res) => {
  const { propertyId } = req.params;
  if (!positiveId(propertyId)) return res.status(400).json({ message: 'Choose a valid property.' });
  try {
    const grant = await access(db, propertyId, req.user, 'create_leases');
    if (grant.status !== 'approved' || grant.owner_deactivated)
      return res.status(409).json({ message: 'This property is unavailable for new leases.' });
    const { rows } = await db.query(`SELECT r.id,r.boarding_house_id,bh.name AS boarding_house_name,
      bh.rules AS property_rules,r.room_number,r.room_type,r.status,r.capacity,r.whole_room_capacity,r.monthly_rate,r.deposit_months,${occupancyFields}
      FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id ${occupancyJoin}
      WHERE r.boarding_house_id=$1 AND bh.status='approved' AND bh.owner_deactivated IS NOT TRUE
        AND r.status='available' AND r.room_type IS DISTINCT FROM 'transient'
      ORDER BY r.room_number,r.id`, [propertyId]);
    res.set('Cache-Control', 'no-store');
    res.json({
      rooms: rows.filter(room => room.available_slots > 0),
      property: { id: grant.id, name: grant.name, status: grant.status, rules: rows[0]?.property_rules },
    });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not load rooms for a lease.' });
  }
});

// Manual leases retain a linked booking so rent checkout, history and occupancy
// use the same source of truth as leases created by accepting a booking.
router.post('/', authenticateToken, rateLimit(30,3600000), async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only owners can add a lease.' });
  const { propertyId } = req.query;
  const delegated = propertyId !== undefined;
  if (delegated && !positiveId(propertyId)) return res.status(400).json({ message: 'Choose a valid property.' });
  const { roomId, tenantEmail, startDate, endDate = null, monthlyRate, depositAmount = 0, depositMonths = 0,
    numberOfOccupants = 1, notes = '', termsConfirmed, rentDueTiming = 'lease_start', rentDueDate = null,
    existingTenancy = false } = req.body || {};
  if (typeof existingTenancy !== 'boolean')
    return res.status(400).json({ message: 'Choose a valid tenancy type.' });
  if (!rentDueTimings.includes(rentDueTiming))
    return res.status(400).json({ message: 'Choose a valid monthly rent due schedule.' });
  if (!validDepositMonths(depositMonths) || !Number.isFinite(calculateDeposit(monthlyRate,depositMonths)))
    return res.status(400).json({ message: 'Select None, 1 Month or 2 Months and enter a valid monthly rent.' });
  if (!positiveId(roomId) || typeof tenantEmail !== 'string' || tenantEmail.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tenantEmail.trim()))
    return res.status(400).json({ message: 'Select a room and enter a valid tenant email.' });
  if (!validDate(startDate) || (endDate !== null && (!validDate(endDate) || endDate <= startDate)))
    return res.status(400).json({ message: 'Choose valid dates. The end date must be after the start date.' });
  if (existingTenancy && (startDate > manilaToday() || rentDueTiming !== 'custom'))
    return res.status(400).json({ message: 'Enter the original start date and choose the first rent date to bill in KALIrent.' });
  if (!validRentSchedule(rentDueTiming, rentDueDate, startDate, endDate))
    return res.status(400).json({ message: 'Choose a valid first due date on or after the lease start and before its end date.' });
  if (Number(numberOfOccupants) !== 1 || !['number','string'].includes(typeof numberOfOccupants))
    return res.status(400).json({ message: 'Each new lease is for one tenant only.' });
  if (!Number.isSafeInteger(cents(monthlyRate)) || !Number.isSafeInteger(cents(depositAmount)) ||
      !Number.isInteger(Number(numberOfOccupants)) || Number(numberOfOccupants) < 1 || Number(numberOfOccupants) > 32767 ||
      typeof notes !== 'string' || notes.length > 3000 || termsConfirmed !== true)
    return res.status(400).json({ message: 'Check the rent, deposit, occupant count and notes, and confirm the tenant agreement.' });
  let client, invitation, savedRecord;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    await lockEmail(client,tenantEmail.trim().toLowerCase());
    const room = (await client.query(`SELECT r.*,bh.status AS property_status FROM rooms r
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      WHERE r.id=$1 AND ${delegated ? 'bh.id' : 'bh.owner_id'}=$2 FOR UPDATE OF r,bh`,
    [Number(roomId), delegated ? Number(propertyId) : req.user.sub])).rows[0];
    const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
    const grant = delegated ? await access(client, propertyId, req.user, 'create_leases', true) : null;
    if (!room) return await reject(404, delegated ? 'Room not found in this property.' : 'Room not found in your properties.');
    if(room.room_type==='transient')return await reject(409,'Use a transient booking with check-in and check-out dates. Transient rooms do not create monthly leases.');
    if ((req.body.rentalMode ?? 'per_slot') !== require('../rooms/monthly-rental').rentalMode(room))
      return await reject(409, 'The rental setup changed. Reopen Add lease and confirm the new terms.');
    if (room.property_status !== 'approved' || room.status !== 'available' || grant?.owner_deactivated)
      return await reject(409, 'Choose an available room in an approved property.');
    if (Number(numberOfOccupants) > Number(room.capacity))
      return await reject(400, `This room allows at most ${room.capacity} occupants.`);
    // Read occupancy in a fresh statement after acquiring the inventory lock.
    // A competing lease may have filled the last slot while this request waited.
    const occupancy = (await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`, [room.id])).rows[0];
    if (!occupancy || !Number.isSafeInteger(Number(occupancy.available_slots)) || Number(occupancy.available_slots) < 1)
      return await reject(409, 'This room has no available slots. Refresh and choose another room.');
    // Pending requests do not reserve slots and must remain pending. Active and
    // invited leases are already counted above; accepted unlinked bookings use
    // only their own slots, not the entire shared room.
    const reserved = await unleasedReservationSlots(client, room.id, startDate, endDate);
    if (reserved === null || Number(occupancy.available_slots) - reserved < 1)
      return await reject(409, 'This room has no available slots after its accepted reservations. Refresh and choose another room.');
    let tenant = (await client.query('SELECT id,role,is_active,account_status FROM users WHERE lower(email)=lower($1) FOR UPDATE', [tenantEmail.trim()])).rows[0];
    if (!tenant) {
      const passwordHash=await hashPassword(randomBytes(32).toString('base64url'));
      tenant=(await client.query(`INSERT INTO users(full_name,email,password_hash,role,is_active,account_status)
        VALUES('Invited tenant',lower($1),$2,'tenant',FALSE,'pending_invitation')
        ON CONFLICT (lower(email)) DO NOTHING RETURNING id,role,is_active,account_status`,[tenantEmail.trim(),passwordHash])).rows[0];
      // A public signup can race with the invitation. Never overwrite that account.
      if(!tenant) tenant=(await client.query('SELECT id,role,is_active,account_status FROM users WHERE lower(email)=lower($1) FOR UPDATE',[tenantEmail.trim()])).rows[0];
    }
    if(!tenant || tenant.role!=='tenant' || (tenant.account_status!=='pending_invitation' && !tenant.is_active))
      return await reject(409,'This email belongs to an unavailable or non-tenant account. Use a different tenant email or contact the administrator.');
    const overlappingLease = await client.query(`
      SELECT 1 FROM leases
      WHERE room_id=$1 AND tenant_id=$2 AND status IN ('active','pending_verification')
        AND start_date < COALESCE($4::date, 'infinity')
        AND COALESCE(end_date, 'infinity') > $3::date
      LIMIT 1`, [room.id, tenant.id, startDate, endDate]);
    if (overlappingLease.rows.length)
      return await reject(409, 'This tenant already has a lease for this room during those dates. Open the existing lease to make changes.');
    const pending=tenant.account_status==='pending_invitation';
    // LS references identify manually entered leases.
    const reference = `LS-${randomBytes(10).toString('hex').toUpperCase()}`;
    const booking = (await client.query(`INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,
      move_out_date,number_of_occupants,primary_purpose,house_rules_accepted,monthly_rate,deposit_amount,status,notes,deposit_months,whole_room_capacity)
      VALUES($1,$2,$3,$4,$5,$6,'other',TRUE,$7,$8,'confirmed',$9,$10,$11) RETURNING id`,
    [reference, Number(roomId), tenant.id, startDate, endDate, 1, monthlyRate, calculateDeposit(monthlyRate,depositMonths), notes.trim(), Number(depositMonths), room.whole_room_capacity])).rows[0];
    const created = (await client.query(`INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,rent_due_timing,rent_due_date,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [booking.id, tenant.id, grant?.owner_id ?? req.user.sub, Number(roomId), startDate, endDate, monthlyRate, rentDueTiming, rentDueDate, pending?'pending_verification':'active'])).rows[0];
    if(pending) invitation=await issueInvitation(client,tenant.id,created.id);
    const record = (await client.query(`${leaseSelect} WHERE l.id=$1`, [created.id])).rows[0];
    if (grant?.relationship === 'manager') {
      await event(client, grant.id, req.user.sub, 'lease_created', null, record.public_reference, { leaseId: created.id });
      await client.query(`INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
        SELECT $1,$2,'lease',$3,full_name || ' added a lease for ' || $4 || ' at ' || $5 || '.',
          jsonb_build_object('type','lease','recordId',$3::bigint)
        FROM users WHERE id=$6`, [grant.owner_id, `manager-lease-created:${created.id}`, created.id,
        /^room\b/i.test(room.room_number) ? room.room_number : `Room ${room.room_number}`, grant.name, req.user.sub]);
    }
    await client.query('COMMIT');
    savedRecord=withBilling(record);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    return res.status(error.status || 500).json({ message: error.status ? error.message : ['42P01','42703','23514'].includes(error.code) ? 'Apply the tenant-lease-invitations migration before adding a lease. No changes were saved.' : 'Could not add the lease. No changes were saved.' });
  } finally { client?.release(); }
  if(invitation) savedRecord.invitation=await deliverInvitation(db,invitation,savedRecord);
  if (delegated) {
    const { id, status, invitation, room_number, boarding_house_name, start_date, monthly_rate } = savedRecord;
    return res.status(201).json({ id, status, invitation, room_number, boarding_house_name, start_date, monthly_rate });
  }
  res.status(201).json(savedRecord);
});

// Keep the lease and booking terms synchronized; receipts and identity never change.
router.put('/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only property owners can edit a lease.' });
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Invalid lease id.' });
  const { confirmEdit, expectedVersion, monthlyRate, depositAmount = 0, depositMonths, numberOfOccupants, endDate = null, notes = '', rentDueTiming, rentDueDate } = req.body || {};
  if (depositMonths !== undefined && !validDepositMonths(depositMonths))
    return res.status(400).json({ message: 'Select None, 1 Month or 2 Months for the deposit rule.' });
  if (rentDueTiming !== undefined && !rentDueTimings.includes(rentDueTiming))
    return res.status(400).json({ message: 'Choose a valid monthly rent due schedule.' });
  if (rentDueDate != null && (!validDate(rentDueDate) || (rentDueTiming !== undefined && rentDueTiming !== 'custom')))
    return res.status(400).json({ message: 'Choose a valid custom first due date.' });
  if (confirmEdit !== true || typeof expectedVersion !== 'string' || !/^[a-f0-9]{32}$/.test(expectedVersion))
    return res.status(400).json({ message: 'Review and confirm the edit. Refresh the lease if its version is missing.' });
  if (!Number.isSafeInteger(cents(monthlyRate)) || !Number.isSafeInteger(cents(depositAmount)) ||
      !Number.isInteger(Number(numberOfOccupants)) || Number(numberOfOccupants) < 1 || Number(numberOfOccupants) > 32767 ||
      (endDate !== null && !validDate(endDate)) || typeof notes !== 'string' || notes.length > 3000)
    return res.status(400).json({ message: 'Check the rent, deposit, occupant count, end date and notes.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const grant = await scope(client, req);
    const lease = (await client.query(`SELECT l.*,${editVersion} AS edit_version,
      to_char(l.rent_due_date,'YYYY-MM-DD') AS rent_due_day,
      to_char(l.start_date,'YYYY-MM-DD') AS start_day,to_char(l.end_date,'YYYY-MM-DD') AS end_day,
      b.status AS booking_status,b.number_of_occupants,b.deposit_amount,b.deposit_months,b.notes,r.capacity,COALESCE((to_jsonb(b)->>'reservation_credit_cents')::bigint,0) AS reservation_credit_cents
      FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      JOIN bookings b ON b.id=l.booking_id WHERE l.id=$1 AND ${grant ? 'bh.id' : 'bh.owner_id'}=$2 FOR UPDATE OF r,b,l,bh`, [Number(req.params.id), grant?.id ?? req.user.sub])).rows[0];
    const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
    if (!lease) return await reject(404, 'Lease not found in your properties.');
    const months = depositMonths === undefined ? lease.deposit_months ?? null : Number(depositMonths);
    const requiredDeposit = months === null ? Number(lease.deposit_amount ?? 0) : calculateDeposit(monthlyRate,months);
    if (!Number.isFinite(requiredDeposit)) return await reject(400, 'The calculated deposit exceeds the allowed amount.');
    const timing = rentDueTiming ?? lease.rent_due_timing ?? 'lease_start';
    const previousDueDate = lease.rent_due_day ?? lease.rent_due_date ?? null;
    const dueDate = timing === 'custom' ? (rentDueDate !== undefined ? rentDueDate : previousDueDate) : null;
    const scheduleChanged = timing !== (lease.rent_due_timing ?? 'lease_start') || dueDate !== previousDueDate;
    if(Number(lease.reservation_credit_cents)>0&&(scheduleChanged||Number(monthlyRate)!==Number(lease.monthly_rate)))return await reject(409,'The first-rent reservation credit fixes this lease rate and billing schedule. Resolve the reservation before changing them.');
    if (!validRentSchedule(timing, dueDate, lease.start_day, scheduleChanged || endDate !== lease.end_day ? endDate : null))
      return await reject(400, 'Choose a first due date on or after the lease start and before its end date.');
    if (!['active', 'ended'].includes(lease.status) || lease.edit_version !== expectedVersion)
      return await reject(409, 'This lease changed since you opened the editor. Close it and refresh before editing again.');
    if ((lease.status === 'active' && !['confirmed', 'checked_in'].includes(lease.booking_status)) ||
        (lease.status === 'ended' && lease.booking_status !== 'completed'))
      return await reject(409, 'The linked booking does not match the lease status. Refresh before editing.');
    if (lease.status === 'ended' && endDate !== lease.end_day)
      return await reject(409, 'An ended lease’s actual end date cannot be changed here. Use Reactivate lease to resume tenancy.');
    if (lease.status === 'active' && endDate !== null && (endDate <= manilaToday() || endDate <= lease.start_day))
      return await reject(400, 'Choose a future end date after the start date, or use End lease to finish the tenancy.');
    if (Number(numberOfOccupants) !== Number(lease.number_of_occupants) && Number(numberOfOccupants) > Number(lease.capacity))
      return await reject(400, `The room allows at most ${lease.capacity} occupants.`);
    if (lease.status === 'active' && (endDate !== lease.end_day || Number(numberOfOccupants) > Number(lease.number_of_occupants))) {
      const overlap = await client.query(`SELECT 1 FROM bookings WHERE room_id=$1 AND id<>$2
        AND status IN ('pending','confirmed','checked_in') AND move_in_date < COALESCE($4::date,'infinity')
        AND COALESCE(move_out_date,'infinity') > $3::date`, [lease.room_id, lease.booking_id, lease.start_day, endDate]);
      if (overlap.rowCount) return await reject(409, 'The edited dates conflict with another booking or lease. Resolve the conflict before saving.');
    }
    const updatedLease = await client.query('UPDATE leases SET monthly_rate=$2,end_date=$3::date,rent_due_timing=$4,rent_due_date=$5::date WHERE id=$1 RETURNING id', [lease.id, monthlyRate, endDate, timing, dueDate]);
    const updatedBooking = await client.query(`UPDATE bookings SET monthly_rate=$2,deposit_amount=$3,number_of_occupants=$4,notes=$5,deposit_months=$7::smallint,
      move_out_date=CASE WHEN $6::date IS NULL THEN NULL WHEN $6::date>move_in_date THEN $6::date ELSE move_out_date END
      WHERE id=$1 RETURNING id`, [lease.booking_id, monthlyRate, requiredDeposit, Number(numberOfOccupants), notes.trim(), endDate, months]);
    if (updatedLease.rowCount !== 1 || updatedBooking.rowCount !== 1) throw new Error('Lease edit was not confirmed.');
    const updated = (await client.query(`${leaseSelect} WHERE l.id=$1`, [lease.id])).rows[0];
    const result = withBilling(updated);
    await notifyLeaseEdit(client, lease, updated);
    await require('./lease-change-audit').recordLeaseChange(client, lease, updated, req.user.sub);
    if (grant) await event(client, grant.id, req.user.sub, 'lease_updated', null, updated.public_reference,
      { recordId: updated.id, roomNumber: updated.room_number });
    await client.query('COMMIT');
    res.json(result);
    wakeWaitlistWorkers();
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not save the lease. No changes were saved.' });
  } finally { client?.release(); }
});

// Restore the same agreement and booking, preserving the rent anchor and payments.
router.post('/:id/reactivate', authenticateToken, async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only property owners can reactivate a lease.' });
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Invalid lease id.' });
  if (req.body?.confirmReactivation !== true) return res.status(400).json({ message: 'Confirm reactivation before restoring this lease.' });
  const id = Number(req.params.id), today = manilaToday(), endDate = req.body.endDate ?? null;
  if (endDate !== null && (!validDate(endDate) || endDate <= today))
    return res.status(400).json({ message: 'Choose a future end date or leave it blank for an open-ended lease.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const grant = await scope(client, req);
    const lease = (await client.query(`SELECT l.*,to_char(l.start_date,'YYYY-MM-DD') AS start_day,
      to_char(b.move_in_date,'YYYY-MM-DD') AS booking_start_day,b.status AS booking_status,b.number_of_occupants,
      r.status AS room_status,r.capacity,r.whole_room_capacity,b.whole_room_capacity AS original_limit,
      bh.status AS property_status,u.is_active AS tenant_active,u.role AS tenant_role
      FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
      JOIN bookings b ON b.id=l.booking_id JOIN users u ON u.id=l.tenant_id
      WHERE l.id=$1 AND ${grant ? 'bh.id' : 'bh.owner_id'}=$2 FOR UPDATE OF r,b,l,bh,u`, [id, grant?.id ?? req.user.sub])).rows[0];
    const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
    if (!lease) return await reject(404, 'Lease not found in your properties.');
    if (lease.status !== 'ended' || lease.booking_status !== 'completed')
      return await reject(409, 'Only ended leases with a completed booking can be reactivated. Refresh the record first.');
    if (lease.original_limit !== lease.whole_room_capacity)
      return await reject(409, 'The rental setup has changed. Create a new lease with the agreed terms.');
    if (lease.whole_room_capacity) {
      const inventory = await client.query(`SELECT ${occupancyFields} FROM rooms r ${occupancyJoin} WHERE r.id=$1`, [lease.room_id]);
      if (Number(inventory.rows[0]?.available_slots) !== 1)
        return await reject(409, 'This entire room is already reserved or leased.');
    }
    if (lease.room_status !== 'available' || lease.property_status !== 'approved')
      return await reject(409, 'The room must be available and its property approved before reactivation.');
    if (!lease.tenant_active || lease.tenant_role !== 'tenant')
      return await reject(409, 'The tenant must have an active tenant account before reactivation.');
    if (lease.start_day > today || lease.booking_start_day > today ||
        (endDate && (endDate <= lease.start_day || endDate <= lease.booking_start_day)))
      return await reject(409, 'Check the original start dates before reactivating this lease.');
    if (!Number.isInteger(Number(lease.number_of_occupants)) || Number(lease.number_of_occupants) < 1 ||
        Number(lease.number_of_occupants) > Number(lease.capacity))
      return await reject(409, 'The original occupant count exceeds the current room capacity. Update the room or create a new agreement.');
    const overlap = await client.query(`SELECT 1 FROM bookings WHERE room_id=$1 AND id<>$2
      AND status IN ('pending','confirmed','checked_in') AND move_in_date < COALESCE($4::date,'infinity')
      AND COALESCE(move_out_date,'infinity') > $3::date`, [lease.room_id, lease.booking_id, today, endDate]);
    if (overlap.rowCount) return await reject(409, 'This room has a conflicting booking or lease from today onward. Resolve it before reactivation.');
    const restored = await client.query("UPDATE leases SET status='active',end_date=$2::date WHERE id=$1 AND status='ended' RETURNING id", [id, endDate]);
    const booking = await client.query("UPDATE bookings SET status='confirmed',move_out_date=$2::date WHERE id=$1 AND status='completed' RETURNING id", [lease.booking_id, endDate]);
    if (restored.rowCount !== 1 || booking.rowCount !== 1) throw new Error('Lease restoration was not confirmed.');
    const ownerId = grant?.owner_id ?? req.user.sub;
    await client.query('DELETE FROM owner_lease_archives WHERE lease_id=$1 AND owner_id=$2', [id, ownerId]);
    await require('./lease-lifecycle').recordEvent(client, {...lease,property_owner_id:ownerId},req.user.sub,'reactivated');
    const updated = (await client.query(`${leaseSelect} WHERE l.id=$1`, [id])).rows[0];
    if (grant) await event(client, grant.id, req.user.sub, 'lease_reactivated', null, updated.public_reference,
      { recordId: updated.id, roomNumber: updated.room_number });
    await client.query('COMMIT');
    res.json(withBilling(updated));
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not reactivate the lease. No changes were saved.' });
  } finally { client?.release(); }
});

// Ending a lease completes the booking without deleting its history.
router.post('/:id/end', authenticateToken, async (req, res) => {
  if (!isAdmin(req.user) && req.user.role !== 'owner')
    return res.status(403).json({ message: 'Only the property owner can end a lease.' });
  const id = Number(req.params.id);
  if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: 'Invalid lease id.' });
  const endDate = req.body?.endDate;
  if (typeof endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      !Number.isFinite(Date.parse(endDate)) || new Date(endDate).toISOString().slice(0, 10) !== endDate)
    return res.status(400).json({ message: 'Choose a valid lease end date.' });
  const today = manilaToday();
  if (endDate > today)
    return res.status(400).json({ message: 'The end date cannot be in the future.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const grant = await scope(client, req);
    const result = await client.query(`SELECT l.*,bh.owner_id AS property_owner_id,bh.id AS property_id,
      to_char(l.start_date, 'YYYY-MM-DD') AS start_day,b.status AS booking_status
      FROM leases l JOIN rooms r ON r.id=l.room_id
      JOIN boarding_houses bh ON bh.id=r.boarding_house_id JOIN bookings b ON b.id=l.booking_id
      WHERE l.id=$1 FOR UPDATE OF r,b,l,bh`, [id]);
    const lease = result.rows[0];
    let failure;
    if (!lease) failure = [404, 'Lease not found.'];
    else if (grant ? Number(lease.property_id) !== Number(grant.id) :
        !isAdmin(req.user) && Number(lease.property_owner_id) !== Number(req.user.sub))
      failure = [403, 'You can only end leases for your own properties.'];
    else if (lease.status !== 'active') failure = [409, 'This lease is no longer active.'];
    else if (endDate < lease.start_day) failure = [400, 'The end date cannot be before the lease start date.'];
    else if (!['confirmed', 'checked_in'].includes(lease.booking_status))
      failure = [409, 'The linked booking is not active. Refresh the lease before continuing.'];
    if (failure) {
      await client.query('ROLLBACK');
      return res.status(failure[0]).json({ message: failure[1] });
    }
    await client.query("UPDATE leases SET status='ended',end_date=$2::date WHERE id=$1", [id, endDate]);
    // Same-day endings retain the planned booking date to respect its strict date constraint.
    await client.query(`UPDATE bookings SET status='completed',
      move_out_date=CASE WHEN $2::date > move_in_date THEN $2::date ELSE move_out_date END
      WHERE id=$1`, [lease.booking_id, endDate]);
    await client.query(`UPDATE rooms SET status='available' WHERE id=$1 AND status='occupied'
      AND NOT EXISTS (SELECT 1 FROM leases WHERE room_id=$1 AND status='active')
      AND NOT EXISTS (SELECT 1 FROM bookings WHERE room_id=$1 AND status IN ('pending','confirmed','checked_in'))`, [lease.room_id]);
    const updated = await client.query(`${leaseSelect} WHERE l.id=$1`, [id]);
    await require('./lease-change-audit').recordLeaseChange(client, lease, updated.rows[0], req.user.sub, 'lease_ended');
    await notifyLeaseEnd(client, updated.rows[0],
      grant ? 'Your property manager' : isAdmin(req.user) ? 'A KALIrent administrator' : 'Your owner');
    if (grant) await event(client, grant.id, req.user.sub, 'lease_ended', null, lease.public_reference,
      { recordId: lease.id, roomNumber: updated.rows[0].room_number });
    await client.query('COMMIT');
    res.json(withBilling(updated.rows[0]));
    wakeWaitlistWorkers();
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not end the lease. No changes were saved.' });
  } finally {
    client?.release();
  }
});
module.exports = router;

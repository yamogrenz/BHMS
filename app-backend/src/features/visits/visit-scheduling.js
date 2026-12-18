const { randomUUID } = require('node:crypto');
const { access, event, fail } = require('../property-team/access');
const { visitResponseMessage } = require('./visit-notification-text');

const conflictMessage = 'This time overlaps a confirmed visit. Choose another time.';
const concurrentUpdateMessage = 'Another visit changed at the same time. Refresh the request and try again.';
function isScheduleConflict(error) {
  return error.code === '23P01' && ['visits_host_schedule', 'visits_room_schedule'].includes(error.constraint);
}

function scheduleFields(visit, property, reviewingHost = `${property}.owner_id`) {
  return `to_char(${visit}.confirmed_visit_at,'YYYY-MM-DD') AS confirmed_visit_date,
    to_char(${visit}.confirmed_visit_at,'HH24:MI:SS') AS confirmed_visit_time,
    to_char(${visit}.proposed_visit_at,'YYYY-MM-DD') AS proposed_visit_date,
    to_char(${visit}.proposed_visit_at,'HH24:MI:SS') AS proposed_visit_time,
    CASE WHEN ${visit}.status IN ('pending','approved') THEN visit_slot_is_booked(
      ${visit}.id,COALESCE(${visit}.visit_host_id,${reviewingHost}),${visit}.room_id,
      COALESCE(${visit}.confirmed_visit_at,${visit}.preferred_visit_date+${visit}.preferred_visit_time)
    ) ELSE false END AS schedule_conflict`;
}

async function scheduleTransaction(db, run) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    if (isScheduleConflict(error)) throw fail(409, conflictMessage);
    if (error.code === '40P01') throw fail(409, concurrentUpdateMessage);
    throw error;
  } finally {
    client.release();
  }
}

async function notify(client, recipient, key, visit, message, manager = false) {
  const target = manager
    ? { type: 'property_team', recordId: Number(visit.property_id) }
    : { type: 'visit', recordId: Number(visit.id) };
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
     VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
    [recipient, key, target.type, target.recordId, message, target],
  );
}

async function proposalRejection(client, { id, start, hostId, propertyId, status }) {
  const { rows: [attempt] } = await client.query(
    `SELECT v.room_id,
      $2::timestamp <= NOW() AT TIME ZONE 'Asia/Manila' AS past,
      visit_slot_is_booked(v.id,$3,v.room_id,$2) AS booked
     FROM visit_requests v JOIN rooms r ON r.id=v.room_id
     WHERE v.id=$1 AND r.boarding_house_id=$4 AND v.status=$5 AND v.status IN ('pending','approved')`,
    [id, start, hostId, propertyId, status],
  );
  if (!attempt) return fail(409, 'This visit request changed. Refresh it and try again.');
  if (attempt.past) return fail(409, 'Choose a time after the current Philippine time.');
  if (!attempt.booked) return fail(409, 'The visit schedule changed. Try again.');

  // A free slot can start at the end of a confirmed visit, rounded up to the picker's whole minutes.
  const { rows: [suggestion] } = await client.query(
    `WITH candidates AS (
       SELECT DISTINCT date_trunc('minute', COALESCE(v.confirmed_visit_at,v.preferred_visit_date+v.preferred_visit_time)
         + INTERVAL '30 minutes 59.999999 seconds') AS starts_at
       FROM visit_requests v JOIN rooms r ON r.id=v.room_id
       JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       WHERE v.status='approved' AND v.id<>$1
         AND (COALESCE(v.visit_host_id,bh.owner_id)=$2 OR v.room_id=$3)
     )
     SELECT to_char(starts_at,'YYYY-MM-DD') AS date,to_char(starts_at,'HH24:MI') AS time,
       CEIL(EXTRACT(EPOCH FROM (starts_at-$4::timestamp))/60)::int AS "minutesLater"
     FROM candidates
     WHERE starts_at>$4 AND NOT visit_slot_is_booked($1,$2,$3,starts_at)
     ORDER BY starts_at LIMIT 1`,
    [id, hostId, attempt.room_id, start],
  );
  return Object.assign(fail(409, conflictMessage), { suggestion });
}

async function propose(db, actor, id, start) {
  return scheduleTransaction(db, async client => {
    const result = await client.query(
      `SELECT v.id,v.tenant_id,v.status,r.room_number,r.boarding_house_id AS property_id
       FROM visit_requests v JOIN rooms r ON r.id=v.room_id WHERE v.id=$1`, [id],
    );
    const visit = result.rows[0];
    if (!visit) throw fail(404, 'Visit request not found.');
    const property = await access(client, visit.property_id, actor, 'manage_visits', true);
    if (property.status !== 'approved' || property.owner_deactivated) {
      throw fail(409, 'This property is unavailable for visits.');
    }

    const proposalId = randomUUID();
    const saved = await client.query(
      `UPDATE visit_requests v
       SET proposed_visit_at=$2,proposed_visit_host_id=$3,visit_proposal_id=$4,tenant_archived_at=NULL
       FROM rooms r
       WHERE v.id=$1 AND v.room_id=r.id AND r.boarding_house_id=$5 AND v.status=$6
         AND v.status IN ('pending','approved')
         AND $2::timestamp > NOW() AT TIME ZONE 'Asia/Manila'
         AND NOT visit_slot_is_booked(v.id,$3,v.room_id,$2)
       RETURNING v.id`,
      [id, start, actor.sub, proposalId, visit.property_id, visit.status],
    );
    if (!saved.rowCount) {
      throw await proposalRejection(client, { id, start, hostId: actor.sub, propertyId: visit.property_id, status: visit.status });
    }
    if (property.relationship === 'manager') {
      await event(client, property.id, actor.sub, 'visit_time_proposed', null, 'Visit ' + visit.id,
        { recordId: visit.id, roomNumber: visit.room_number, proposedTime: start });
    }
    await notify(client, visit.tenant_id, 'visit-time-offered:' + proposalId, visit,
      `A new visit time was proposed for ${property.name}. Review it in My visit requests.`);
    return { message: 'New time sent to the tenant.' };
  });
}

async function respond(db, tenant, id, proposalId, accept) {
  return scheduleTransaction(db, async client => {
    const { rows: [visit] } = await client.query(
      `SELECT v.id,v.proposed_visit_host_id,bh.id AS property_id,bh.owner_id,bh.name,
         u.full_name AS tenant_name,r.room_number,r.room_type
       FROM visit_requests v JOIN users u ON u.id=v.tenant_id
       JOIN rooms r ON r.id=v.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
       WHERE v.id=$1 AND v.tenant_id=$2 AND v.visit_proposal_id=$3`, [id, tenant.sub, proposalId],
    );
    if (!visit) throw fail(409, 'This proposal has changed. Refresh to review the latest visit time.');
    if (accept) {
      const property = await access(client, visit.property_id, { role: 'owner', sub: visit.proposed_visit_host_id }, 'manage_visits', true)
        .catch(error => {
          if ([403, 404].includes(error.status)) throw fail(409, 'The visit host is unavailable. Ask for a new time.');
          throw error;
        });
      if (property.status !== 'approved' || property.owner_deactivated) {
        throw fail(409, 'This property is unavailable for visits.');
      }
    }
    const updated = await client.query(
      `UPDATE visit_requests SET
       status=CASE WHEN $4 THEN 'approved' ELSE status END,
       confirmed_visit_at=CASE WHEN $4 THEN proposed_visit_at ELSE confirmed_visit_at END,
       visit_host_id=CASE WHEN $4 THEN proposed_visit_host_id ELSE visit_host_id END,
       visit_proposal_id=NULL,proposed_visit_at=NULL,proposed_visit_host_id=NULL
       WHERE id=$1 AND tenant_id=$2 AND visit_proposal_id=$3 AND status IN ('approved','pending')
         AND (NOT $4 OR proposed_visit_at > NOW() AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [id, tenant.sub, proposalId, accept],
    );
    if (!updated.rowCount) throw fail(409, 'The proposal changed or expired. Refresh the request.');

    const key = 'visit-time-response:' + proposalId;
    const decision = accept ? 'accepted' : 'declined';
    await notify(client, visit.owner_id, key, visit, visitResponseMessage(visit, decision));
    if (String(visit.proposed_visit_host_id) !== String(visit.owner_id)) {
      await notify(client, visit.proposed_visit_host_id, key, visit,
        `The tenant ${decision} the proposed visit time for ${visit.name}.`, true);
    }
    return { message: accept ? 'Visit time confirmed.' : 'Proposed time declined.' };
  });
}

module.exports = { conflictMessage, concurrentUpdateMessage, isScheduleConflict, scheduleFields, propose, respond };

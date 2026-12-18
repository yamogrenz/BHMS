const { fail } = require('../property-team/access');

// Only these fields travel with a message. Never copy private notes or payment details.
const sources = {
  visit: {
    table: 'visit_requests',
    fields: `x.public_reference AS reference,
      to_char(COALESCE(x.confirmed_visit_at, x.preferred_visit_date + x.preferred_visit_time),'YYYY-MM-DD') AS date,
      to_char(COALESCE(x.confirmed_visit_at, x.preferred_visit_date + x.preferred_visit_time),'HH24:MI') AS time,
      (x.confirmed_visit_at IS NOT NULL) AS confirmed`,
  },
  booking: {
    table: 'bookings',
    fields: `x.booking_reference AS reference,to_char(x.move_in_date,'YYYY-MM-DD') AS date,
      to_char(x.move_out_date,'YYYY-MM-DD') AS "endDate"`,
  },
  lease: {
    table: 'leases',
    fields: `x.public_reference AS reference,to_char(x.start_date,'YYYY-MM-DD') AS date,
      to_char(x.end_date,'YYYY-MM-DD') AS "endDate"`,
  },
};

async function readRecord(client, { kind, id }, { tenantId, ownerId, propertyId }, lock = false) {
  if (typeof kind !== 'string' || !Object.hasOwn(sources, kind) || !/^[1-9]\d{0,14}$/.test(String(id)))
    throw fail(400, 'Choose a valid visit, booking or lease.');
  const { table, fields } = sources[kind];
  const { rows } = await client.query(
    `SELECT x.id,x.status,bh.id AS "propertyId",bh.name AS property,r.room_number AS room,
       r.room_type AS "roomType",${fields}
     FROM ${table} x JOIN rooms r ON r.id=x.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
     WHERE x.id=$1 AND ($2::bigint IS NULL OR x.tenant_id=$2)
       AND ($3::bigint IS NULL OR bh.owner_id=$3) AND ($4::bigint IS NULL OR bh.id=$4)
       ${kind === 'lease' ? 'AND x.owner_id=bh.owner_id' : ''}
     ${lock ? 'FOR SHARE OF x,r,bh' : ''}`, [id,tenantId,ownerId,propertyId]);
  if (!rows.length) throw fail(404, 'This record is unavailable. Refresh your records and try again.');
  return { kind, ...rows[0] };
}

async function tenantRecord(client, user, record, ownerId) {
  if (user.role !== 'tenant' || !/^[1-9]\d{0,14}$/.test(String(ownerId)))
    throw fail(403, 'Choose your own record and its property owner.');
  return readRecord(client, record, {tenantId:user.sub, ownerId}, true);
}

module.exports = { readRecord, tenantRecord };

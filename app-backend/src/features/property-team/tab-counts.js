const { access, fail } = require('./access');

// Match the workspace lists, independently of the status filters on Overview.
const byRoom = (table, room = 'item.room_id') =>
  `${table} JOIN rooms r ON r.id=${room} WHERE r.boarding_house_id=m.property_id`;
const sources = {
  rooms: 'rooms item WHERE item.boarding_house_id=m.property_id',
  bookings: byRoom('bookings item'),
  visits: byRoom('visit_requests item'),
  maintenance: byRoom('maintenance_requests item'),
  leases: byRoom('leases item'),
  payments: byRoom('payments item JOIN bookings b ON b.id=item.booking_id', 'b.room_id'),
  messages: `property_team_messages item JOIN property_team_threads t ON t.id=item.thread_id
    WHERE t.property_id=m.property_id AND item.actor_id<>m.manager_id AND item.unsent_at IS NULL`,
  reviews: 'property_reviews item WHERE item.property_id=m.property_id AND item.hidden_at IS NULL',
};

async function counts(db, propertyId, user) {
  const grant = await access(db, propertyId, user);
  if (grant.relationship !== 'manager') throw fail(403, 'Manager access required.');
  const fields = Object.entries(sources)
    .filter(([key]) => grant.permissions.includes(key))
    .map(([key, source]) => `(SELECT count(*)::int FROM ${source}
      AND item.created_at > COALESCE((SELECT seen_through FROM property_team_tab_reads
        WHERE invitation_id=m.invitation_id AND section='${key}'), i.accepted_at, m.created_at)
      AND item.created_at <= statement_timestamp()) AS ${key}`);
  const result = await db.query(
    `SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS through
       ${fields.length ? ', ' + fields.join(', ') : ''}
     FROM property_memberships m JOIN property_manager_invitations i ON i.id=m.invitation_id
     WHERE m.id=$1 AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW())
       AND m.permissions=$2::text[]`, [grant.membership_id, grant.permissions],
  );
  if (!result.rowCount) throw fail(403, 'Manager access changed. Refresh the workspace.');
  const { through, ...counts } = result.rows[0];
  return { through, counts };
}

async function markSeen(client, propertyId, user, { section, through } = {}) {
  if (!Object.hasOwn(sources, section) || typeof section !== 'string' ||
      typeof through !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(through) ||
      !Number.isFinite(Date.parse(through)) || new Date(through).toISOString() !== through.slice(0, 23) + 'Z')
    throw fail(400, 'Choose a tab and its last refresh time.');
  const grant = await access(client, propertyId, user, section, true);
  if (grant.relationship !== 'manager') throw fail(403, 'Manager access required.');
  // Only acknowledge the returned snapshot. Delayed requests cannot rewind another device.
  await client.query(
    `INSERT INTO property_team_tab_reads (invitation_id, section, seen_through)
     SELECT m.invitation_id, $2, $3::timestamptz
     FROM property_memberships m JOIN property_manager_invitations i ON i.id=m.invitation_id
     WHERE m.id=$1 AND $3::timestamptz BETWEEN COALESCE(i.accepted_at, m.created_at) AND NOW()
     ON CONFLICT (invitation_id, section) DO UPDATE SET seen_through=EXCLUDED.seen_through
       WHERE property_team_tab_reads.seen_through < EXCLUDED.seen_through`,
    [grant.membership_id, section, through],
  );
  return { section };
}

module.exports = { counts, markSeen };

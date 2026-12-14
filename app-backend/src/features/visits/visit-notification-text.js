function visitResponseMessage({ tenant_name, room_number, room_type }, decision) {
  const tenant = tenant_name?.trim() || 'The tenant';
  const number = room_number.trim();
  const room = /^(room|bedspace)\b/i.test(number) ? number : 'Room ' + number;
  const type = room_type?.trim().replace(/\b[a-z]/g, letter => letter.toUpperCase());
  return `${tenant} ${decision} the proposed visit time for ${room}${type ? ' (' + type + ')' : ''}.`;
}

async function formatLegacyVisitResponses(client, ownerId, notifications) {
  const legacy = notifications.flatMap(row => {
    if (row.target.type !== 'visit' || !row.event_key?.startsWith('visit-time-response:')) return [];
    const decision = /^The tenant (accepted|declined) the proposed visit time for /.exec(row.message)?.[1];
    return decision ? [{ row, decision }] : [];
  });
  if (!legacy.length) return;

  const ids = [...new Set(legacy.map(({ row }) => row.target.recordId))];
  const { rows } = await client.query(
    `SELECT v.id,u.full_name AS tenant_name,r.room_number,r.room_type
     FROM visit_requests v
     JOIN users u ON u.id=v.tenant_id
     JOIN rooms r ON r.id=v.room_id
     JOIN boarding_houses bh ON bh.id=r.boarding_house_id
     WHERE v.id=ANY($1::bigint[]) AND bh.owner_id=$2`,
    [ids, ownerId],
  );
  const visits = new Map(rows.map(visit => [String(visit.id), visit]));
  for (const { row, decision } of legacy) {
    const visit = visits.get(String(row.target.recordId));
    if (visit) row.message = visitResponseMessage(visit, decision);
  }
}

module.exports = { visitResponseMessage, formatLegacyVisitResponses };

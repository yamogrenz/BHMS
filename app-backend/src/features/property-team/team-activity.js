const { fail } = require('./access');

const categories = {
  rooms: ['room'], bookings: ['booking'], visits: ['visit'], maintenance: ['maintenance'],
  leases: ['lease'], payments: ['payment', 'utility'], messages: ['team'],
  permissions: ['manager', 'permissions', 'invitation'], properties: ['property'], reviews: ['review'],
};
const role = `CASE WHEN e.actor_id=$2 THEN 'Owner' WHEN u.role='tenant' THEN 'Tenant'
  WHEN u.id IS NOT NULL THEN 'Manager' END`;
const references = `LEFT JOIN property_team_record_refs ref
  ON ref.property_id=e.property_id AND ref.record_key=team_record_key(e)`;
const people = `LEFT JOIN users u ON u.id=e.actor_id
  LEFT JOIN users subject ON subject.id=e.subject_id AND subject.id<>e.actor_id
  LEFT JOIN property_manager_invitations invitation ON invitation.property_id=e.property_id
    AND invitation.id=CASE WHEN e.action IN ('manager_invited','invitation_revoked')
      AND e.details->>'invitationId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      THEN (e.details->>'invitationId')::uuid END`;

function validDate(value) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// The owner check is done by the calling route. Never join current memberships:
// revoking access must not remove a manager's earlier actions from the history.
async function activityPage(db, propertyId, ownerId, query = {}, size = 10) {
  const { page = '1', q = '', role: actor = '', category = '', period = '', from, to, through } = query;
  if (Object.values(query).some(value => typeof value !== 'string') ||
      !/^[1-9]\d{0,8}$/.test(page) || q.length > 120 ||
      (through !== undefined && !/^[1-9]\d{0,17}$/.test(through)) ||
      !['', 'Owner', 'Manager', 'Tenant'].includes(actor) ||
      (category && !Object.hasOwn(categories, category)) ||
      !['', 'today', '7', '30', 'custom'].includes(period))
    throw fail(400, 'Check the activity filters and page number.');

  const values = [propertyId, ownerId];
  const bind = value => '$' + values.push(value);
  const filters = ['e.property_id=$1'];
  if (through) filters.push('e.id<=' + bind(through));
  if (actor) filters.push(`(${role})=${bind(actor)}`);
  if (category) filters.push(`split_part(e.action,'_',1)=ANY(${bind(categories[category])}::text[])`);
  if (q.trim()) {
    filters.push(`strpos(lower(concat_ws(' ',u.full_name,subject.full_name,invitation.email,
      ref.short_code,ref.public_id,e.record_reference,replace(e.action,'_',' '))),lower(${bind(q.trim())})) > 0`);
  }
  if (period) {
    const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date";
    let start, end;
    if (period === 'custom') {
      if (!validDate(from) || !validDate(to) || from > to) throw fail(400, 'Choose a valid start and end date.');
      start = bind(from) + '::date';
      end = bind(to) + '::date';
    } else {
      start = today + ' - ' + bind(period === 'today' ? 0 : Number(period) - 1) + '::integer';
      end = today;
    }
    filters.push(`e.created_at >= ((${start})::timestamp AT TIME ZONE 'Asia/Manila')`,
      `e.created_at < ((${end} + 1)::timestamp AT TIME ZONE 'Asia/Manila')`);
  }

  // Count and page in the same snapshot. Only fetch full event details for the visible rows.
  const { rows } = await db.query(`
    WITH matches AS NOT MATERIALIZED (
      SELECT e.id FROM property_team_events e
      ${q.trim() || actor ? people : ''}
      ${q.trim() ? references : ''}
      WHERE ${filters.join(' AND ')}
    )
    SELECT stats.total, e.id,e.action,e.created_at,u.full_name AS actor_name,e.details,
      coalesce(ref.short_code,e.record_reference) AS record_reference,ref.public_id AS record_uuid,
      ${role} AS actor_role,subject.full_name AS subject_name,invitation.email AS invited_email,
      invitation.expires_at AS invitation_expires_at
    FROM (SELECT count(*)::int AS total FROM matches) stats
    LEFT JOIN (SELECT id FROM matches ORDER BY id DESC LIMIT ${bind(size)} OFFSET ${bind((Number(page)-1)*size)}) visible ON true
    LEFT JOIN property_team_events e ON e.id=visible.id
    ${people}
    ${references}
    ORDER BY e.id DESC`, values);
  const events = rows.filter(row => row.id != null).map(({ total, ...item }) => item);
  return { events, total: rows[0].total, through: through || events[0]?.id || null };
}
module.exports = { activityPage };

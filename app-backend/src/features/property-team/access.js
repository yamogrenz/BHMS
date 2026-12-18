const fail = (status, message) => Object.assign(new Error(message), { status });
const capabilities = Object.freeze({
  rooms: 'View rooms',
  edit_rooms: 'Edit room descriptions and public visibility',
  edit_rooms_full: 'Full room editing',
  bookings: 'View booking requests',
  review_bookings: 'Accept and decline booking requests',
  visits: 'View visit requests',
  manage_visits: 'Approve and decline visit requests',
  maintenance: 'View maintenance requests',
  manage_maintenance: 'Respond to maintenance requests',
  leases: 'View lease summaries',
  create_leases: 'Create leases',
  payments: 'View payment summaries',
  messages: 'View tenant conversations and internal notes',
  reply_messages: 'Reply to tenants, manage conversations and add notes',
  reviews: 'View and report property reviews',
});
const dependencies = {
  edit_rooms: 'rooms',
  edit_rooms_full: 'rooms',
  review_bookings: 'bookings',
  manage_visits: 'visits',
  manage_maintenance: 'maintenance',
  create_leases: 'leases',
  reply_messages: 'messages',
};
function permissions(value) {
  if (
    !Array.isArray(value) ||
    value.length > Object.keys(capabilities).length ||
    value.some((p) => !Object.hasOwn(capabilities, p)) ||
    new Set(value).size !== value.length
  )
    throw fail(400, 'Choose valid property permissions.');
  for (const [write, read] of Object.entries(dependencies))
    if (value.includes(write) && !value.includes(read))
      throw fail(400, 'Enable viewing before allowing changes.');
  return [...value].sort();
}
const eligible = (alias) =>
  `${alias}.role='owner' AND ${alias}.is_active=TRUE AND ${alias}.account_status='active' AND ${alias}.owner_verification_status='approved'`;
// Run in the same transaction as every write. FOR SHARE serializes writes with
// owner revocation/permission changes, while preserving the inventory lock rules.
async function access(client, propertyId, user, capability = null, lock = false) {
  // Competing listing edits must not both take a shared lock and then try to upgrade it.
  const propertyLock = lock === 'updateProperty' ? 'FOR UPDATE OF bh FOR SHARE OF u' : lock ? 'FOR SHARE OF bh,u' : '';
  const property = (
    await client.query(
      `SELECT bh.id,bh.owner_id,bh.name,bh.status,bh.owner_deactivated,u.full_name AS owner_name
    FROM boarding_houses bh JOIN users u ON u.id=bh.owner_id WHERE bh.id=$1 AND ${eligible('u')} ${propertyLock}`,
      [propertyId],
    )
  ).rows[0];
  if (!property) throw fail(404, 'Property not found or its owner is unavailable.');
  if (user.role === 'owner' && Number(property.owner_id) === Number(user.sub))
    return { ...property, relationship: 'owner', permissions: Object.keys(capabilities) };
  if (user.role !== 'owner') throw fail(403, 'You do not have access to this property workspace.');
  const membership = (
    await client.query(
      `SELECT m.id,m.permissions,m.expires_at FROM property_memberships m
    JOIN users u ON u.id=m.manager_id WHERE m.property_id=$1 AND m.manager_id=$2 AND m.owner_id=$3
    AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW()) AND ${eligible('u')}
    AND u.email_verified_at IS NOT NULL ${lock ? 'FOR SHARE OF m,u' : ''}`,
      [propertyId, user.sub, property.owner_id],
    )
  ).rows[0];
  if (!membership || (capability && !membership.permissions.includes(capability)))
    throw fail(403, 'Your manager access expired, was revoked, or does not allow this action.');
  return {
    ...property,
    ...membership,
    id: property.id,
    membership_id: membership.id,
    relationship: 'manager',
  };
}
async function owner(client, propertyId, user, lock = false) {
  const grant = await access(client, propertyId, user, null, lock);
  if (grant.relationship !== 'owner') throw fail(403, 'Only the property owner can manage access.');
  return grant;
}
async function event(
  client,
  propertyId,
  actorId,
  action,
  subjectId = null,
  reference = null,
  details = {},
) {
  const saved = (
    await client.query(
      `INSERT INTO property_team_events(property_id,actor_id,action,subject_id,record_reference,details)
    VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
      [propertyId, actorId, action, subjectId, reference, JSON.stringify(details)],
    )
  ).rows[0];
  await require('./record-activity').notifyOwner(client, saved.id, propertyId, actorId, action, details);
  if (['manager_joined', 'manager_revoked', 'permissions_changed'].includes(action)) {
    await client.query(
      `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      SELECT recipient,$1,'property_team',bh.id,$2||' · '||bh.name,jsonb_build_object('type','property_team','recordId',bh.id)
      FROM boarding_houses bh CROSS JOIN LATERAL (SELECT bh.owner_id AS recipient UNION SELECT $4::bigint) people
      WHERE bh.id=$3 AND recipient<>$5 ON CONFLICT(recipient_id,event_key) DO NOTHING`,
      [
        'property-team-access:' + saved.id,
        action.replaceAll('_', ' '),
        propertyId,
        subjectId,
        actorId,
      ],
    );
  }
}
module.exports = { fail, capabilities, permissions, eligible, access, owner, event };

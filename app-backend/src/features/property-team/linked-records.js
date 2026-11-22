// Preview the same dependencies that the RESTRICT foreign keys protect.
// Older test/maintenance schemas may not have the delegation migration yet.
async function available(db) {
  const result = await db.query(
    "SELECT to_regclass('property_memberships') AS memberships, to_regclass('property_manager_invitations') AS invitations, to_regclass('property_team_threads') AS threads, to_regclass('property_team_messages') AS messages",
  );
  return Object.values(result.rows[0] || {}).filter(Boolean).length === 4;
}
async function propertyCounts(db, propertyId) {
  if (!(await available(db))) return {};
  const result = await db.query(
    `SELECT
    (SELECT COUNT(*) FROM property_memberships WHERE property_id=$1) AS memberships,
    (SELECT COUNT(*) FROM property_manager_invitations WHERE property_id=$1) AS invitations,
    (SELECT COUNT(*) FROM property_team_threads WHERE property_id=$1) AS conversations`,
    [propertyId],
  );
  const row = result.rows[0];
  return {
    'manager access history': Number(row.memberships),
    'manager invitations': Number(row.invitations),
    'property team conversations': Number(row.conversations),
  };
}
async function userCounts(db, userIds) {
  if (!(await available(db))) return new Map();
  const result = await db.query(
    `SELECT u.id,
    (SELECT COUNT(*) FROM property_memberships WHERE manager_id=u.id OR owner_id=u.id) AS memberships,
    (SELECT COUNT(*) FROM property_manager_invitations WHERE owner_id=u.id) AS invitations,
    (SELECT COUNT(*) FROM property_team_threads WHERE tenant_id=u.id) AS conversations,
    (SELECT COUNT(*) FROM property_team_messages WHERE actor_id=u.id) AS messages
    FROM users u WHERE u.id=ANY($1::bigint[])`,
    [userIds],
  );
  return new Map(
    result.rows.map((row) => [
      Number(row.id),
      {
        'manager access history': Number(row.memberships),
        'manager invitations': Number(row.invitations),
        'property team conversations': Number(row.conversations),
        'property team messages': Number(row.messages),
      },
    ]),
  );
}
module.exports = { propertyCounts, userCounts };

// Presentation only: delegated managers retain the existing owner workspace role.
// Authorization must continue to use the role and property-team permissions.
function accountType(user) {
  if (user.role !== 'owner') return user.role;
  return user.account_type === 'manager' || user.onboarding_profile?.applicantType === 'manager'
    ? 'manager'
    : 'owner';
}

const accountTypeSql = `CASE WHEN role = 'owner' AND onboarding_profile->>'applicantType' = 'manager' THEN 'manager' ELSE role END AS account_type`;

module.exports = { accountType, accountTypeSql };

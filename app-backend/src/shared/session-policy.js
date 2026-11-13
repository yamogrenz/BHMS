// API polling and token renewal never extend inactivity. Only /auth/activity does.
function sessionPolicy(role) {
  return role === 'admin'
    ? { idleSeconds: 15 * 60, absoluteSeconds: 4 * 60 * 60 }
    : { idleSeconds: 30 * 60, absoluteSeconds: 8 * 60 * 60 };
}

// Keep existing sessions within the new limits, including sessions issued earlier.
const activeSessionSql = `s.revoked_at IS NULL AND s.expires_at > NOW()
  AND s.created_at + CASE WHEN u.role='admin' THEN INTERVAL '4 hours' ELSE INTERVAL '8 hours' END > NOW()
  AND s.last_seen_at + CASE WHEN u.role='admin' THEN INTERVAL '15 minutes' ELSE INTERVAL '30 minutes' END > NOW()
  AND s.version=u.session_version AND u.is_active=TRUE AND u.account_status='active'`;

function sessionTiming(user) {
  const policy = sessionPolicy(user.role);
  const created = new Date(user.session_created_at).getTime();
  return {
    expiresAt: Math.min(
      new Date(user.session_expires_at).getTime(),
      created + policy.absoluteSeconds * 1000,
    ),
    idleExpiresAt: new Date(user.session_last_seen_at).getTime() + policy.idleSeconds * 1000,
    idleSeconds: policy.idleSeconds,
  };
}
module.exports = { sessionPolicy, activeSessionSql, sessionTiming };

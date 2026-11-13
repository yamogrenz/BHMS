const { randomBytes, randomUUID } = require('node:crypto');
const { digest } = require('../../shared/secret-box');
const { fingerprint, audit } = require('../../shared/persistent-rate-limit');
const { safeUser, restricted } = require('./owner-onboarding');
const { createAccessToken, ROLE_PERMISSIONS } = require('../../shared/auth');
const { sessionPolicy, activeSessionSql, sessionTiming } = require('../../shared/session-policy');
const lifetimeMs = 8 * 60 * 60 * 1000;
function trustedOrigin(req) {
  const origin = req.get('Origin') || '';
  const allowed = (process.env.CORS_ORIGINS || process.env.APP_PUBLIC_URL || '')
    .split(',')
    .map((v) => v.trim());
  const local =
    process.env.NODE_ENV !== 'production' &&
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  if (!local && !allowed.includes(origin))
    throw Object.assign(new Error('This request origin is not allowed.'), { status: 403 });
  if (!origin) throw Object.assign(new Error('A browser origin is required.'), { status: 403 });
  return origin;
}
function cookieName(origin) {
  return (
    (process.env.NODE_ENV === 'production' ? '__Secure-' : '') +
    'kr_session_' +
    digest(origin).slice(0, 12)
  );
}
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/api/auth',
  maxAge: lifetimeMs,
});
function cookie(req, origin) {
  const name = cookieName(origin);
  return (
    (req.get('Cookie') || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(name + '='))
      ?.slice(name.length + 1) || ''
  );
}
function browserSession(req, res, next) {
  try {
    if (req.get('X-KALIrent-Session') !== '1')
      return res.status(403).json({ message: 'A session request header is required.' });
    req.sessionOrigin = trustedOrigin(req);
    next();
  } catch (error) {
    next(error);
  }
}
function response(user, sid) {
  return {
    user: safeUser(user),
    accessToken: createAccessToken(user, sid, sessionTiming(user)),
    permissions: restricted(user) ? [] : ROLE_PERMISSIONS[user.role],
    next: restricted(user) ? '/owner-onboarding' : '/dashboard',
  };
}
async function issue(db, req, res, user) {
  const origin = trustedOrigin(req),
    token = randomBytes(32).toString('base64url'),
    id = randomUUID();
  const stored = await db.query(
    `INSERT INTO auth_sessions(id,user_id,refresh_hash,version,origin,expires_at,user_agent,ip_hash)
    VALUES($1,$2,$3,$4,$5,NOW()+($8::int * INTERVAL '1 second'),$6,$7)
    RETURNING created_at,last_seen_at,expires_at`,
    [
      id,
      user.id,
      digest(token),
      Number(user.session_version || 0),
      origin,
      (req.get('User-Agent') || '').slice(0, 200),
      fingerprint(req.ip || ''),
      sessionPolicy(user.role).absoluteSeconds,
    ],
  );
  // A login replaces the browser's prior session, rather than leaving it orphaned.
  const old = cookie(req, origin);
  if (old)
    await db.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE refresh_hash=$1 AND origin=$2 AND revoked_at IS NULL',
      [digest(old), origin],
    );
  res.cookie(cookieName(origin), token, cookieOptions()).set('Cache-Control', 'no-store');
  await audit(db, req, 'login_success', user.id);
  await db.query('DELETE FROM auth_rate_limits WHERE key=$1', [
    'login-account-ip:' + fingerprint(user.email.toLowerCase() + ':' + req.ip),
  ]);
  const row = stored.rows[0];
  return response(
    {
      ...user,
      session_created_at: row.created_at,
      session_last_seen_at: row.last_seen_at,
      session_expires_at: row.expires_at,
    },
    id,
  );
}
async function lookup(db, req) {
  const token = cookie(req, req.sessionOrigin);
  if (!/^[\w-]{43}$/.test(token)) return null;
  return (
    await db.query(
      `SELECT u.*,s.id AS sid,s.created_at AS session_created_at,
      s.last_seen_at AS session_last_seen_at,s.expires_at AS session_expires_at
      FROM auth_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.refresh_hash=$1 AND s.origin=$2 AND ${activeSessionSql}`,
      [digest(token), req.sessionOrigin],
    )
  ).rows[0];
}
async function revokeCookie(db, req, res) {
  const token = cookie(req, req.sessionOrigin);
  if (token)
    await db.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE refresh_hash=$1 AND origin=$2 AND revoked_at IS NULL',
      [digest(token), req.sessionOrigin],
    );
  res.clearCookie(cookieName(req.sessionOrigin), { ...cookieOptions(), maxAge: undefined });
}
module.exports = {
  revokeCookie,
  browserSession,
  trustedOrigin,
  cookieName,
  cookieOptions,
  cookie,
  response,
  issue,
  lookup,
};

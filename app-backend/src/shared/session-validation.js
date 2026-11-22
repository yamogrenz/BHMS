const jwt = require('jsonwebtoken');
const { activeSessionSql } = require('./session-policy');

function sessionValidation(db) {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return next();
    let claims;
    try {
      claims = jwt.verify(header.slice(7), process.env.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: 'kalirent',
        audience: 'kalirent-api',
      });
      if (typeof claims.sid !== 'string' || !/^[\da-f-]{36}$/i.test(claims.sid))
        throw new Error('Missing session');
    } catch {
      return res.status(401).json({ message: 'Access token is invalid or expired.' });
    }
    try {
      const user = (
        await db.query(
          "SELECT id,role,is_active,account_status,owner_verification_status,session_version,owner_onboarding_required,email_verified_at,to_jsonb(users)->'onboarding_profile' AS onboarding_profile FROM users WHERE id=$1",
          [claims.sub],
        )
      ).rows[0];
      const session = (
        await db.query(
          `SELECT s.id FROM auth_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.id=$1 AND s.user_id=$2 AND s.version=$3 AND ${activeSessionSql}`,
          [claims.sid, claims.sub, claims.ver],
        )
      ).rows[0];
      if (
        !user ||
        !session ||
        !user.is_active ||
        user.account_status !== 'active' ||
        user.role !== claims.role ||
        Number(user.session_version) !== Number(claims.ver || 0)
      )
        return res
          .status(401)
          .json({ message: 'Your session is no longer active. Please sign in again.' });
      req.sessionUser = user;
      res.set('Cache-Control', 'no-store');
      if (require('../features/auth/owner-onboarding').restricted(user)) {
        const pathname = (req.originalUrl || req.url || '/').split('?')[0];
        const allowed =
          /^\/api\/auth\/step-up(?:\/|$)/.test(pathname) ||
          /^\/api\/auth\/owner-onboarding(?:\/|$)/.test(pathname) ||
          /^\/api\/auth\/sessions\/[a-f0-9-]{36}$/i.test(pathname) ||
          /^\/api\/auth\/password-change\/(request|resend|confirm|cancel)$/.test(pathname) ||
          [
            '/api/auth/me',
            '/api/auth/permissions',
            '/api/auth/logout-all',
            '/api/auth/sessions',
            '/api/auth/mfa/setup',
            '/api/auth/mfa/disable',
            '/api/auth/mfa/verify',
            '/api/legal/acknowledgments',
            '/api/property-team/invitations/pending',
            '/api/property-team/capabilities',
          ].includes(pathname) ||
          /^\/api\/support(?:\/|$)/.test(pathname) ||
          (pathname === '/api/message-media/support' && req.method === 'POST') ||
          (/^\/api\/message-media\/[a-f0-9-]{36}$/i.test(pathname) &&
            ['GET', 'DELETE'].includes(req.method));
        if (!allowed)
          return res.status(403).json({
            code: 'OWNER_ONBOARDING_REQUIRED',
            next: '/owner-onboarding',
            message: 'Complete owner verification before accessing rental management.',
          });
      }
      next();
    } catch {
      res
        .status(503)
        .json({ message: 'Account verification is temporarily unavailable. Please try again.' });
    }
  };
}
module.exports = { sessionValidation };

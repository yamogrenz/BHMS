const { createHmac } = require('node:crypto');
const fingerprint = (value) =>
  createHmac('sha256', process.env.JWT_SECRET).update(String(value)).digest('hex');
async function consume(db, scope, value, limit, windowMs) {
  const key = scope + ':' + fingerprint(value);
  const { rows } = await db.query(
    `INSERT INTO auth_rate_limits(key,count,expires_at)
    VALUES($1,1,NOW()+$2::bigint*INTERVAL '1 millisecond')
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN auth_rate_limits.expires_at<=NOW() THEN 1 ELSE auth_rate_limits.count+1 END,
    expires_at=CASE WHEN auth_rate_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE auth_rate_limits.expires_at END
    RETURNING count,GREATEST(1,CEIL(EXTRACT(EPOCH FROM expires_at-NOW())))::int AS retry`,
    [key, windowMs],
  );
  return { allowed: rows[0].count <= limit, retry: rows[0].retry, key };
}
function limit(scope, maximum, windowMs, identity = (req) => req.user?.sub || req.ip) {
  return async (req, res, next) => {
    try {
      const result = await consume(
        require('../config/database'),
        scope,
        identity(req),
        maximum,
        windowMs,
      );
      if (!result.allowed)
        return res
          .set('Retry-After', String(result.retry))
          .status(429)
          .json({
            message: 'Too many requests. Please try again later.',
            retryAfter: result.retry,
          });
      next();
    } catch (error) {
      next(error);
    }
  };
}
async function audit(db, req, event, userId = null, account = '') {
  await db.query(
    'INSERT INTO auth_events(user_id,event,account_hash,ip_hash) VALUES($1,$2,$3,$4)',
    [userId, event, account ? fingerprint(account) : null, fingerprint(req.ip || '')],
  );
}
module.exports = { consume, limit, fingerprint, audit };

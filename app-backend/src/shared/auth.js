const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const ROLE_PERMISSIONS = Object.freeze({
  guest: [
    'boarding_houses:read',
    'rooms:read',
    'amenities:read',
    'profile:read_own',
    'profile:update_own',
  ],
  tenant: [
    'boarding_houses:read',
    'rooms:read',
    'amenities:read',
    'bookings:create',
    'bookings:read_own',
    'bookings:cancel_own',
    'payments:read_own',
    'profile:update_own',
  ],
  owner: [
    'boarding_houses:create',
    'boarding_houses:read_own',
    'boarding_houses:update_own',
    'amenities:read',
    'amenities:update_own',
    'rooms:create_own',
    'rooms:update_own',
    'rooms:delete_own',
    'bookings:read_for_own_houses',
    'bookings:update_for_own_houses',
    'payments:read_for_own_houses',
    'payments:create_for_own_houses',
    'profile:update_own',
  ],
  admin: ['*'],
});

function createAccessToken(user, sid, timing) {
  if (!sid) throw new Error('An active server session is required.');
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      ver: Number(user.session_version || 0),
      sid,
      ...(timing ? {
        session_exp: Math.floor(timing.expiresAt / 1000),
        idle_exp: Math.floor(timing.idleExpiresAt / 1000),
        idle_seconds: timing.idleSeconds,
      } : {}),
    },
    process.env.JWT_SECRET,
    {
      expiresIn: '15m',
      issuer: 'kalirent',
      audience: 'kalirent-api',
      algorithm: 'HS256',
    },
  );
}

function authenticateToken(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization || !authorization.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'A Bearer access token is required.' });
  }

  try {
    req.user = jwt.verify(authorization.slice(7), process.env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    next();
  } catch {
    return res.status(401).json({ message: 'Access token is invalid or expired.' });
  }
}

function authorize(...requiredPermissions) {
  return (req, res, next) => {
    const permissions = ROLE_PERMISSIONS[req.user.role] || [];
    const allowed =
      permissions.includes('*') ||
      requiredPermissions.every((permission) => permissions.includes(permission));

    if (!allowed) {
      return res
        .status(403)
        .json({ message: 'You do not have permission to perform this action.' });
    }

    next();
  };
}

module.exports = {
  ROLE_PERMISSIONS,
  bcrypt,
  createAccessToken,
  authenticateToken,
  authorize,
};

const express = require('express');
const cors = require('cors');
require('./config/environment');

const authRoutes = require('./features/auth/auth.routes.js');
const systemRoutes = require('./features/system/system.routes.js');
const userRoutes = require('./features/users/users.routes.js');
const boardingHouseRoutes = require('./features/properties/boarding-houses.routes.js');
const amenityRoutes = require('./features/amenities/amenities.routes.js');
const roomRoutes = require('./features/rooms/rooms.routes.js');
const roomImageRoutes = require('./features/rooms/room-images.routes.js');
const bookingRoutes = require('./features/bookings/bookings.routes.js');
const paymentRoutes = require('./features/payments/payments.routes.js');
const imageRoutes = require('./features/images/images.routes.js');
const leaseRoutes = require('./features/leases/leases.routes.js');
const visitRoutes = require('./features/visits/visits.routes.js');
const messageRoutes = require('./features/messages/messages.routes.js');
const path = require('path');
const { uploadsDirectory } = require('./config/paths');

const app = express();
app.set('trust proxy', require('./config/trusted-proxies').trustedProxies());

const { securityHeaders, safeErrorResponses, logError } = require('./shared/security');
app.disable('x-powered-by');
app.use(securityHeaders, safeErrorResponses);
app.use(
  cors({
    credentials: true,
    origin: (origin, done) => {
      const trusted = (process.env.CORS_ORIGINS || process.env.APP_PUBLIC_URL || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      const local =
        process.env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin || '');
      done(null, !origin || local || trusted.includes(origin));
    },
  }),
);
// Capture rejected log requests even when session validation ends the request early.
app.use('/api/system/logs', require('./features/system/system-logs').auditDenials(require('./config/database')));
app.use(
  ['/api', '/uploads'],
  require('./shared/session-validation').sessionValidation(require('./config/database')),
);
app.use(
  '/uploads',
  require('./features/images/file-access').uploadAccess(require('./config/database')),
);
// Permit photos are submitted as base64 data URLs during property application.
app.use('/api/payments/webhooks/paymongo', (req, res) =>
  res
    .status(410)
    .json({
      message:
        'Online payment processing has been removed. Submit a receipt for owner verification.',
    }),
);
// Enforce limits before parsing. Large JSON photos are accepted only on an authenticated session.
app.use('/api/auth', (req, res, next) => {
  // Cookie-only renewal/activity have dedicated limits and must not consume the
  // login/signup budget while several people use the same network.
  if (req.method === 'POST' && ['/session', '/activity'].includes(req.path)) return next();
  if (!['POST', 'PUT', 'PATCH'].includes(req.method) || req.sessionUser) return next();
  return require('./shared/persistent-rate-limit').limit(
    'auth-ingress',
    120,
    15 * 60000,
    (request) => request.ip,
  )(req, res, next);
});
const smallJson = express.json({ limit: '16kb' }),
  photoJson = express.json({ limit: '42mb' });
const admitUpload=require('./shared/upload-admission').uploadAdmission({db:require('./config/database')});
app.use(admitUpload);
app.use((req, res, next) => (req.sessionUser ? photoJson : smallJson)(req, res, next));
// Small prepared photos also consume the account allowance; large requests
// already hold an admission slot before their JSON body is allocated.
app.use(admitUpload);

app.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res
      .status(413)
      .json({ message: 'The request is too large. Please use smaller images or less text.' });
  }
  next(error);
});

app.use('/api/auth', authRoutes);
app.use('/api/legal', require('./features/legal/legal.routes'));
app.use('/api/system', systemRoutes);
app.use('/api/dashboard', require('./features/system/dashboard-updates.routes'));
app.use('/api/reports', require('./features/reports/reports.routes'));
app.use('/api/notifications', require('./features/system/notifications.routes').router);
app.use('/api/users', userRoutes);
app.use('/api/boarding-houses', boardingHouseRoutes);
app.use('/api/amenities', amenityRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/room-images', roomImageRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/images', imageRoutes);
app.use('/api/leases', leaseRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/message-media', require('./features/messages/message-media.routes'));
app.use('/api/maintenance', require('./features/maintenance/maintenance.routes'));
app.use('/api/support', require('./features/support/support.routes'));
app.use('/api/reviews', require('./features/reviews/reviews.routes')(require('./config/database')));
app.use('/api/property-team', require('./features/property-team/property-team.routes')(require('./config/database')));
app.use((error, req, res, next) => {
  logError(error);
  if (res.headersSent) return next(error);
  res
    .status(error.status >= 400 && error.status < 500 ? error.status : 500)
    .json({
      message:
        error.status >= 400 && error.status < 500
          ? error.message
          : 'The request could not be completed. Please try again.',
    });
});

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

module.exports = app;

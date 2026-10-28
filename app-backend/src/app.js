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
// Only loopback reverse proxies may supply HTTPS forwarding information.
app.set('trust proxy', 'loopback');

app.use(cors());
app.use('/uploads', express.static(uploadsDirectory));
// Compatibility fallback for older room uploads saved before multipart fields were read.
app.use('/uploads/room', express.static(path.join(uploadsDirectory, 'other')));
// Permit photos are submitted as base64 data URLs during property application.
app.post(
  '/api/payments/webhooks/paymongo/platform',
  express.raw({ type: 'application/json', limit: '1mb' }),
  require('./features/payments/linked-accounts').platformWebhook,
);
app.post(
  '/api/payments/webhooks/paymongo/linked/:ownerId/:mode',
  express.raw({ type: 'application/json', limit: '1mb' }),
  require('./features/payments/gateway.routes.js').linkedWebhook,
);
app.post(
  '/api/payments/webhooks/paymongo/:ownerId',
  express.raw({ type: 'application/json', limit: '1mb' }),
  require('./features/payments/gateway.routes.js').webhook,
);
app.use(express.json({ limit: '40mb' }));

app.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res
      .status(413)
      .json({ message: 'Uploaded permit photos are too large. Please use smaller images.' });
  }
  next(error);
});

app.use('/api/auth', authRoutes);
app.use('/api/system', systemRoutes);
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
app.use('/api/maintenance', require('./features/maintenance/maintenance.routes'));

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

module.exports = app;

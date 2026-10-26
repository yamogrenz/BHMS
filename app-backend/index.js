const express = require('express');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./routes/auth/auth.routes');
const systemRoutes = require('./routes/system/system.routes');
const userRoutes = require('./routes/users/users.routes');
const boardingHouseRoutes = require('./routes/boarding-houses/boarding-houses.routes');
const amenityRoutes = require('./routes/amenities/amenities.routes');
const roomRoutes = require('./routes/rooms/rooms.routes');
const roomImageRoutes = require('./routes/room-images/room-images.routes');
const bookingRoutes = require('./routes/bookings/bookings.routes');
const paymentRoutes = require('./routes/payments/payments.routes');
const imageRoutes = require('./routes/images/images.routes');
const leaseRoutes = require('./routes/leases/leases.routes');
const visitRoutes = require('./routes/visits/visits.routes');
const messageRoutes = require('./routes/messages/messages.routes');
const path = require('path');

const app = express();
// Only loopback reverse proxies may supply HTTPS forwarding information.
app.set('trust proxy', 'loopback');

app.use(cors());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// Compatibility fallback for older room uploads saved before multipart fields were read.
app.use('/uploads/room', express.static(path.join(__dirname, 'uploads', 'other')));
// Permit photos are submitted as base64 data URLs during property application.
app.post('/api/payments/webhooks/paymongo/:ownerId', express.raw({ type: 'application/json', limit: '1mb' }), require('./routes/payments/gateway.routes').webhook);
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

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  require('./services/room-waitlist').startWaitlistWorker(require('./db'));
});

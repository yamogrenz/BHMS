const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { occupancyJoin } = require('./room-occupancy');

// Photos belong to the listing; business records and waitlist entries must be preserved.
const roomLinksQuery = `SELECT COALESCE(occupancy.leased_occupants,0) AS occupants,
  jsonb_build_object(
    'bookings',(SELECT COUNT(*) FROM bookings WHERE room_id=r.id),
    'leases',(SELECT COUNT(*) FROM leases WHERE room_id=r.id),
    'visit requests',(SELECT COUNT(*) FROM visit_requests WHERE room_id=r.id),
    'payments',(SELECT COUNT(*) FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE b.room_id=r.id),
    'payment attempts',(SELECT COUNT(*) FROM payment_gateway_attempts a JOIN payments p ON p.id=a.payment_id JOIN bookings b ON b.id=p.booking_id WHERE b.room_id=r.id),
    'maintenance requests',(SELECT COUNT(*) FROM maintenance_requests WHERE room_id=r.id),
    'waitlist entries',(SELECT COUNT(*) FROM room_availability_waitlist WHERE room_id=r.id)
  ) AS linked_record_counts
  FROM rooms r ${occupancyJoin} WHERE r.id=$1`;
const roomId = (value) =>
  /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
    ? Number(value)
    : null;
const canDelete = (snapshot) =>
  Number(snapshot.occupants) === 0 &&
  Object.values(snapshot.linked_record_counts).every((count) => Number(count) === 0);
const blockedMessage =
  'This room has occupants or linked records and cannot be deleted. Booking, lease, visit, payment, maintenance and waitlist history must be preserved.';
const details = (snapshot) => ({
  canDelete: canDelete(snapshot),
  occupants: Number(snapshot.occupants),
  linkedRecordCounts: snapshot.linked_record_counts,
});
const ownedRoomQuery =
  'SELECT r.id,r.room_number,bh.owner_id FROM rooms r JOIN boarding_houses bh ON bh.id=r.boarding_house_id WHERE r.id=$1';

module.exports = function roomDeletionRoutes(db) {
  const router = express.Router();
  router.get(
    '/:id/deletion-check',
    authenticateToken,
    authorize('rooms:delete_own'),
    async (req, res) => {
      const id = roomId(req.params.id);
      if (!id) return res.status(400).json({ message: 'Invalid room id.' });
      try {
        const room = (await db.query(ownedRoomQuery, [id])).rows[0];
        if (!room)
          return res.status(404).json({ message: 'Room no longer exists. Refresh the list.' });
        if (req.user.role !== 'admin' && Number(room.owner_id) !== Number(req.user.sub))
          return res.status(403).json({ message: 'Not your room.' });
        const snapshot = (await db.query(roomLinksQuery, [id])).rows[0];
        if (!snapshot)
          return res.status(404).json({ message: 'Room no longer exists. Refresh the list.' });
        res
          .set('Cache-Control', 'no-store')
          .json({
            ...details(snapshot),
            message: canDelete(snapshot)
              ? 'This room is vacant and has no linked records.'
              : blockedMessage,
          });
      } catch {
        res
          .status(503)
          .json({
            message: 'Could not check linked records. No room was changed. Please try again.',
          });
      }
    },
  );
  router.delete('/:id', authenticateToken, authorize('rooms:delete_own'), async (req, res) => {
    const id = roomId(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid room id.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      // This also blocks new room FK references until the transaction completes.
      const room = (await client.query(ownedRoomQuery + ' FOR UPDATE OF r', [id])).rows[0];
      if (!room || (req.user.role !== 'admin' && Number(room.owner_id) !== Number(req.user.sub))) {
        await client.query('ROLLBACK');
        return res
          .status(room ? 403 : 404)
          .json({ message: room ? 'Not your room.' : 'Room no longer exists. Refresh the list.' });
      }
      const snapshot = (await client.query(roomLinksQuery, [id])).rows[0];
      if (!canDelete(snapshot)) {
        await client.query('ROLLBACK');
        return res
          .status(409)
          .json({ code: 'ROOM_HAS_LINKED_RECORDS', message: blockedMessage, ...details(snapshot) });
      }
      const deleted = await client.query('DELETE FROM rooms WHERE id=$1 RETURNING id', [id]);
      if (deleted.rowCount !== 1) throw new Error('Room changed during deletion.');
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      const linked = ['23503', '23001'].includes(error.code);
      res
        .status(linked ? 409 : 503)
        .json({
          ...(linked ? { code: 'ROOM_HAS_LINKED_RECORDS' } : {}),
          message: linked
            ? blockedMessage
            : 'Could not delete this room. No linked records were removed. Please try again.',
        });
    } finally {
      client?.release();
    }
  });
  return router;
};
module.exports.roomLinksQuery = roomLinksQuery;

const { positiveId } = require('../payments/payment-fields');
const finalStatuses = ['cancelled', 'rejected', 'expired', 'completed'];

// Reused for reads and locked writes. A late receipt makes an archived booking
// visible again until review/refund is resolved; the archive never hides work.
const reasonSql = (alias = 'b') => `CASE
  WHEN ${alias}.status NOT IN ('cancelled','rejected','expired','completed')
    THEN 'Only finished bookings can be archived. Cancel a pending request first.'
  WHEN ${alias}.reservation_state IN ('under_review','refund_review','refund_required')
    OR COALESCE(${alias}.transient_refund_cents,0)>0
    THEN 'Resolve the payment review or refund before archiving this booking.'
  WHEN EXISTS(SELECT 1 FROM payments ap WHERE ap.booking_id=${alias}.id AND ap.payment_status='pending')
    THEN 'A payment is awaiting review. Keep this booking visible until it is resolved.'
  ELSE NULL END`;
const fieldsSql = (alias = 'b') => `${reasonSql(alias)} AS tenant_archive_block_reason,
  (${reasonSql(alias)}) IS NULL AS tenant_archive_eligible,
  EXISTS(SELECT 1 FROM payments ah WHERE ah.booking_id=${alias}.id) AS tenant_has_payment_history`;

const handler = (db) => async (req, res) => {
  if (req.user.role !== 'tenant')
    return res.status(403).json({ message: 'Only the booking tenant can archive their requests.' });
  const { bookings, archived, confirmAction } = req.body || {};
  if (
    typeof archived !== 'boolean' ||
    confirmAction !== true ||
    !Array.isArray(bookings) ||
    !bookings.length ||
    bookings.length > 100 ||
    bookings.some(
      (record) =>
        !record ||
        !positiveId(record.id) ||
        typeof record.expectedStatus !== 'string' ||
        ![
          'pending',
          'awaiting_payment',
          'payment_review',
          'confirmed',
          'checked_in',
          ...finalStatuses,
        ].includes(record.expectedStatus) ||
        (archived && !finalStatuses.includes(record.expectedStatus)),
    ) ||
    new Set(bookings.map((record) => Number(record.id))).size !== bookings.length
  )
    return res.status(400).json({ message: 'Review and confirm up to 100 eligible bookings.' });
  const ids = bookings.map((record) => Number(record.id)).sort((a, b) => a - b);
  const expected = new Map(bookings.map((record) => [Number(record.id), record.expectedStatus]));
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const reject = async (code, message) => {
      await client.query('ROLLBACK');
      return res.status(code).json({ message });
    };
    const scope = (
      await client.query(
        'SELECT id,room_id FROM bookings WHERE id=ANY($1::bigint[]) AND tenant_id=$2',
        [ids, req.user.sub],
      )
    ).rows;
    if (scope.length !== ids.length)
      return await reject(
        404,
        'Some bookings were not found in your account. Nothing was changed.',
      );
    // Match review/cancellation lock order, then recheck ownership and state.
    const rooms = [...new Set(scope.map((record) => Number(record.room_id)))].sort((a, b) => a - b);
    await client.query('SELECT id FROM rooms WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE', [
      rooms,
    ]);
    const locked = (
      await client.query(
        'SELECT * FROM bookings WHERE id=ANY($1::bigint[]) AND tenant_id=$2 ORDER BY id FOR UPDATE',
        [ids, req.user.sub],
      )
    ).rows;
    if (
      locked.length !== ids.length ||
      locked.some(
        (record) =>
          record.status !== expected.get(Number(record.id)) ||
          !rooms.includes(Number(record.room_id)) ||
          (archived ? !!record.tenant_archived_at : !record.tenant_archived_at),
      )
    )
      return await reject(
        409,
        'A selected booking changed. Refresh and review it again. Nothing was changed.',
      );
    if (archived) {
      const blocked = (
        await client.query(
          `SELECT ${reasonSql()} AS reason FROM bookings b WHERE b.id=ANY($1::bigint[])`,
          [ids],
        )
      ).rows.find((record) => record.reason);
      if (blocked) return await reject(409, blocked.reason);
    }
    const result = await client.query(
      `UPDATE bookings SET tenant_archived_at=${archived ? 'NOW()' : 'NULL'} WHERE id=ANY($1::bigint[]) AND tenant_id=$2 RETURNING id,tenant_archived_at`,
      [ids, req.user.sub],
    );
    if (result.rowCount !== ids.length) throw Error('Archive count mismatch');
    await client.query('COMMIT');
    res.json({ bookings: result.rows, archived });
  } catch {
    if (client) await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not update your archive. No changes were saved.' });
  } finally {
    client?.release();
  }
};
module.exports = { handler, fieldsSql };

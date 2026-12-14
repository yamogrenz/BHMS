const { positiveId } = require('../payments/payment-fields');

// Approved visits remain visible through their scheduled time and a 24-hour buffer.
const eligibleSql = (alias = 'vr') => `(${alias}.status IN ('declined','cancelled') OR (
  ${alias}.status='approved' AND
  (COALESCE(${alias}.confirmed_visit_at,${alias}.preferred_visit_date+${alias}.preferred_visit_time) AT TIME ZONE 'Asia/Manila') <= NOW()-INTERVAL '24 hours'
  AND (${alias}.proposed_visit_at IS NULL OR (${alias}.proposed_visit_at AT TIME ZONE 'Asia/Manila') <= NOW())
)) IS TRUE`;

const handler = (db) => async (req, res) => {
  if (req.user.role !== 'tenant')
    return res.status(403).json({ message: 'Only the visit tenant can manage their archive.' });
  const { visits, archived, confirmAction } = req.body || {};
  if (
    typeof archived !== 'boolean' ||
    confirmAction !== true ||
    !Array.isArray(visits) ||
    !visits.length ||
    visits.length > 100 ||
    visits.some(
      (visit) =>
        !visit ||
        !positiveId(visit.id) ||
        !['pending', 'approved', 'declined', 'cancelled'].includes(visit.expectedStatus),
    ) ||
    new Set(visits.map((visit) => Number(visit.id))).size !== visits.length
  )
    return res
      .status(400)
      .json({ message: 'Confirm the action and select up to 100 valid visit requests.' });
  const ids = visits.map((visit) => Number(visit.id)).sort((a, b) => a - b),
    expected = new Map(visits.map((visit) => [Number(visit.id), visit.expectedStatus]));
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const reject = async (status, message) => {
      await client.query('ROLLBACK');
      return res.status(status).json({ message });
    };
    const rows = (
      await client.query(
        `SELECT vr.*,${eligibleSql()} AS tenant_archive_eligible FROM visit_requests vr
      WHERE vr.id=ANY($1::bigint[]) AND vr.tenant_id=$2 ORDER BY vr.id FOR UPDATE`,
        [ids, req.user.sub],
      )
    ).rows;
    if (rows.length !== ids.length)
      return await reject(
        404,
        'Some visit requests were not found in your account. Nothing was changed.',
      );
    if (
      rows.some(
        (row) =>
          row.status !== expected.get(Number(row.id)) ||
          (archived ? !!row.tenant_archived_at : !row.tenant_archived_at),
      )
    )
      return await reject(
        409,
        'A selected visit request changed. Refresh and review it again. Nothing was changed.',
      );
    if (archived && rows.some((row) => !row.tenant_archive_eligible))
      return await reject(
        409,
        'Archive cancelled or declined visits, or approved visits at least 24 hours after their scheduled time. Cancel pending visits first.',
      );
    const result = await client.query(
      `UPDATE visit_requests SET tenant_archived_at=${archived ? 'NOW()' : 'NULL'}
      WHERE id=ANY($1::bigint[]) AND tenant_id=$2 RETURNING id,tenant_archived_at`,
      [ids, req.user.sub],
    );
    if (result.rowCount !== ids.length) throw Error('Archive count mismatch');
    await client.query('COMMIT');
    res.json({ visits: result.rows, archived });
  } catch {
    if (client) await client.query('ROLLBACK');
    res
      .status(500)
      .json({ message: 'Could not update your visit archive. No changes were saved.' });
  } finally {
    client?.release();
  }
};
module.exports = { eligibleSql, handler };

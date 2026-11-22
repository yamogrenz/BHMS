const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { positiveId } = require('../payments/payment-fields');

async function recordEvent(client, lease, actorId, action, reason = '', reviewReference = null) {
  await client.query(`INSERT INTO lease_lifecycle_events
    (lease_id,lease_reference,booking_id,owner_id,actor_id,action,reason,review_reference)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
  [lease.id, lease.public_reference, lease.booking_id, lease.property_owner_id, actorId, action, reason, reviewReference]);
}

module.exports = function leaseLifecycle(db) {
  const router = express.Router();
  for (const action of ['archive', 'restore']) {
    router.post(`/:id/${action}`, authenticateToken, async (req, res) => {
      if (req.user.role !== 'owner') return res.status(403).json({ message: 'Only owners can organize their lease list.' });
      if (!positiveId(req.params.id) || req.body?.confirmed !== true)
        return res.status(400).json({ message: 'Choose a lease and confirm this action.' });
      let client;
      try {
        client = await db.connect();
        await client.query('BEGIN');
        const lease = (await client.query(`SELECT l.*,bh.owner_id AS property_owner_id,b.status AS booking_status
          FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
          JOIN bookings b ON b.id=l.booking_id WHERE l.id=$1 AND bh.owner_id=$2 FOR UPDATE OF l,bh`,
        [Number(req.params.id), req.user.sub])).rows[0];
        if (!lease || (action === 'archive' && (lease.status !== 'ended' || lease.booking_status !== 'completed'))) {
          await client.query('ROLLBACK');
          return res.status(lease ? 409 : 404).json({ message: lease
            ? 'Only ended leases with a completed booking can be archived. Refresh the record first.'
            : 'Lease not found in your properties.' });
        }
        const changed = action === 'archive'
          ? await client.query(`INSERT INTO owner_lease_archives(lease_id,owner_id,archived_by)
              VALUES($1,$2,$2) ON CONFLICT(lease_id,owner_id) DO NOTHING RETURNING archived_at`, [lease.id, req.user.sub])
          : await client.query('DELETE FROM owner_lease_archives WHERE lease_id=$1 AND owner_id=$2 RETURNING lease_id', [lease.id, req.user.sub]);
        if (changed.rowCount) await recordEvent(client, lease, req.user.sub, action === 'archive' ? 'archived' : 'restored');
        // Idempotent retries return the current visibility rather than a new timestamp.
        const state = (await client.query('SELECT archived_at FROM owner_lease_archives WHERE lease_id=$1 AND owner_id=$2', [lease.id, req.user.sub])).rows[0];
        await client.query('COMMIT');
        res.json({ id: lease.id, owner_archived_at: state?.archived_at ?? null, message: action === 'archive'
          ? 'Lease archived in your view. Details and payment history are preserved.'
          : 'Lease restored to your list. Its tenancy status is unchanged.' });
      } catch (error) {
        if (client) await client.query('ROLLBACK');
        res.status(500).json({ message: 'Could not update your lease list. No changes were saved.' });
      } finally { client?.release(); }
    });
  }

  // No routine owner deletion. An administrator must document a specific
  // retention review and verify that a zero-value mistake/test is not an agreement.
  router.delete('/:id', authenticateToken, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Archive ended leases instead. Permanent deletion requires an administrator retention review.' });
    const { confirmDeletion, recordKind, reason, retentionReviewReference, noContractOrDispute } = req.body || {};
    if (!positiveId(req.params.id) || confirmDeletion !== true || !['mistake','test'].includes(recordKind) ||
        typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 1000 ||
        typeof retentionReviewReference !== 'string' || retentionReviewReference.trim().length < 5 || retentionReviewReference.length > 200 ||
        noContractOrDispute !== true)
      return res.status(400).json({ message: 'Confirm a mistake/test record, give its reason and retention review reference, and confirm there is no contract, dispute or legal hold.' });
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      const lease = (await client.query(`SELECT l.*,bh.owner_id AS property_owner_id,b.status AS booking_status,
        b.monthly_rate AS booking_rate,b.deposit_amount,b.reservation_fee_cents,b.reservation_credit_cents,
        b.reservation_state,b.reservation_terms_accepted_at
        FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        JOIN bookings b ON b.id=l.booking_id WHERE l.id=$1 FOR UPDATE OF r,b,l,bh`, [Number(req.params.id)])).rows[0];
      const reject = async (status, message) => { await client.query('ROLLBACK'); return res.status(status).json({ message }); };
      if (!lease) return await reject(404, 'Lease not found.');
      if (lease.status !== 'ended' || lease.booking_status !== 'completed')
        return await reject(409, 'Only ended leases with a completed booking can be considered for exceptional deletion.');
      // An ended lease's current-month remaining amount is zero even when old
      // rent is unpaid. Never use that display value as deletion clearance.
      if (![lease.monthly_rate,lease.booking_rate,lease.deposit_amount,lease.reservation_fee_cents,lease.reservation_credit_cents].every(value => value !== null && value !== undefined && Number(value) === 0) ||
          lease.reservation_terms_accepted_at || !['not_required','cancelled'].includes(lease.reservation_state))
        return await reject(409, 'This lease has financial or accepted reservation terms. Archive it to preserve the agreement.');
      const protectedRecords = (await client.query(`SELECT
        EXISTS(SELECT 1 FROM payments WHERE booking_id=$1) OR
        EXISTS(SELECT 1 FROM room_utility_charges WHERE lease_id=$2 OR booking_id=$1) OR
        EXISTS(SELECT 1 FROM reservation_audit_events WHERE booking_id=$1) OR
        EXISTS(SELECT 1 FROM support_tickets WHERE related_type IN ('lease','booking')
          AND ((related_type='lease' AND related_id=$2) OR (related_type='booking' AND related_id=$1))) AS protected`,
      [lease.booking_id, lease.id])).rows[0];
      if (protectedRecords?.protected !== false)
        return await reject(409, 'Linked payments, utility charges or support history protect this lease. Archive it instead.');
      await recordEvent(client, lease, req.user.sub, 'deleted', `${recordKind}: ${reason.trim()}`, retentionReviewReference.trim());
      const removed = await client.query("DELETE FROM leases WHERE id=$1 AND status='ended' RETURNING id", [lease.id]);
      if (removed.rowCount !== 1) throw new Error('Lease deletion was not confirmed.');
      await client.query('COMMIT');
      res.json({ deletedId: lease.id, message: 'Mistaken/test lease deleted. Its linked booking and deletion audit were preserved.' });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      res.status(['23503','23001'].includes(error.code) ? 409 : 500).json({ message: ['23503','23001'].includes(error.code)
        ? 'Linked records protect this lease. Archive it instead.' : 'Could not delete the lease. No changes were saved.' });
    } finally { client?.release(); }
  });
  return router;
};
module.exports.recordEvent = recordEvent;

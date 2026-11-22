const express = require('express');
const { authenticateToken, authorize } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { userParam,userSelection } = require('../../shared/public-user-id');
const router = express.Router();
// A deleted inbox entry can leave an empty conversation behind. There is no
// shared message history to preserve in that case. Keep this predicate shared
// by the preview and transactional recheck so the UI matches deletion behavior.
const removableConversation = (conversation, userId) => `
  NOT EXISTS(SELECT 1 FROM chat_messages history WHERE history.conversation_id=${conversation}.id)
  AND EXISTS(SELECT 1 FROM chat_inbox_state inbox WHERE inbox.conversation_id=${conversation}.id
    AND inbox.user_id=${userId} AND inbox.deleted_at IS NOT NULL)`;
// Block business dependencies even when an older FK would cascade (e.g. visits).
const dependencyQuery = `SELECT u.id,array_remove(ARRAY[
  CASE WHEN EXISTS(SELECT 1 FROM boarding_houses x WHERE x.owner_id=u.id) THEN 'properties' END,
  CASE WHEN EXISTS(SELECT 1 FROM bookings x WHERE x.tenant_id=u.id) THEN 'bookings' END,
  CASE WHEN EXISTS(SELECT 1 FROM visit_requests x WHERE x.tenant_id=u.id) THEN 'visit requests' END,
  CASE WHEN EXISTS(SELECT 1 FROM leases x WHERE x.tenant_id=u.id OR x.owner_id=u.id) THEN 'leases' END,
  CASE WHEN EXISTS(SELECT 1 FROM chat_conversations x WHERE (x.tenant_id=u.id OR x.owner_id=u.id)
    AND NOT (${removableConversation('x', 'u.id')}))
    OR EXISTS(SELECT 1 FROM chat_messages x WHERE x.sender_id=u.id) THEN 'messages' END,
  CASE WHEN EXISTS(SELECT 1 FROM owner_payment_accounts x WHERE x.owner_id=u.id) THEN 'merchant account' END,
  CASE WHEN EXISTS(SELECT 1 FROM owner_linked_payment_accounts x WHERE x.owner_id=u.id) THEN 'linked payment account' END,
  CASE WHEN EXISTS(SELECT 1 FROM maintenance_requests x WHERE x.tenant_id=u.id OR x.owner_id=u.id)
    OR EXISTS(SELECT 1 FROM maintenance_request_events x WHERE x.actor_id=u.id) THEN 'maintenance requests' END,
  CASE WHEN EXISTS(SELECT 1 FROM payment_gateway_attempts x WHERE x.owner_id=u.id) THEN 'payment history' END,
  CASE WHEN EXISTS(SELECT 1 FROM images x WHERE x.owner_id=u.id AND (x.property_id IS NOT NULL OR x.room_id IS NOT NULL)) THEN 'property/room images' END
  ],NULL) AS linked_records FROM users u WHERE u.id=ANY($1::bigint[])`;
// A read-only snapshot for the Manage Account card. Deletion still rechecks under locks.
const deletionCheckQuery = `SELECT u.id,u.public_id,u.full_name,u.email,u.role,u.is_active,
  jsonb_build_object(
    'properties',(SELECT COUNT(*) FROM boarding_houses h WHERE h.owner_id=u.id),
    'bookings',(SELECT COUNT(*) FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id WHERE b.tenant_id=u.id OR h.owner_id=u.id),
    'payments',(SELECT COUNT(*) FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id WHERE b.tenant_id=u.id OR h.owner_id=u.id),
    'visit requests',(SELECT COUNT(*) FROM visit_requests v JOIN rooms r ON r.id=v.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id WHERE v.tenant_id=u.id OR h.owner_id=u.id),
    'leases',(SELECT COUNT(*) FROM leases l WHERE l.tenant_id=u.id OR l.owner_id=u.id),
    'conversations',(SELECT COUNT(*) FROM chat_conversations c WHERE (c.tenant_id=u.id OR c.owner_id=u.id)
      AND NOT (${removableConversation('c', 'u.id')})),
    'messages',(SELECT COUNT(*) FROM chat_messages m WHERE m.sender_id=u.id),
    'merchant account',(SELECT COUNT(*) FROM owner_payment_accounts a WHERE a.owner_id=u.id),
    'linked payment accounts',(SELECT COUNT(*) FROM owner_linked_payment_accounts a WHERE a.owner_id=u.id),
    'maintenance requests',(SELECT COUNT(*) FROM maintenance_requests m WHERE m.tenant_id=u.id OR m.owner_id=u.id),
    'payment attempts',(SELECT COUNT(*) FROM payment_gateway_attempts a WHERE a.owner_id=u.id),
    'property/room images',(SELECT COUNT(*) FROM images i WHERE i.owner_id=u.id AND (i.property_id IS NOT NULL OR i.room_id IS NOT NULL))
  ) AS linked_record_counts FROM users u WHERE u.id=ANY($1::bigint[]) ORDER BY u.id`;

router.get('/deletion-check', authenticateToken, authorize('users:manage'), userSelection(db,'query'), async (req, res) => {
  const raw = req.publicUserIds.map(String);
  const ids = raw.map(Number);
  if (
    !ids.length ||
    ids.length > 100 ||
    raw.some((id) => !/^\d+$/.test(id)) ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  )
    return res.status(400).json({ message: 'Select 1–100 unique accounts to check.' });
  if (ids.includes(Number(req.user.sub)))
    return res.status(400).json({ message: 'Your signed-in account cannot be deleted.' });
  try {
    const result = await db.query(deletionCheckQuery, [ids]);
    if (result.rows.length !== ids.length)
      return res
        .status(404)
        .json({ message: 'An account no longer exists. Refresh the accounts list.' });
    const teamLinks = await require('../property-team/linked-records').userCounts(db,ids);
    const accounts = result.rows.map(({ linked_record_counts: originalCounts, ...account }) => {
      const linked_record_counts = {...originalCounts,...teamLinks.get(Number(account.id))};
      return ({
      ...account,
      linkedRecordCounts: linked_record_counts,
      linkedRecords: Object.keys(linked_record_counts).filter(
        (key) => Number(linked_record_counts[key]) > 0,
      ),
    }); });
    res
      .set('Cache-Control', 'no-store')
      .json({ accounts, canDelete: accounts.every((account) => !account.linkedRecords.length) });
  } catch {
    res.status(503).json({
      message: 'Could not check linked records. Refresh and try again. No accounts were changed.',
    });
  }
});
async function removeUsers(req, res, ids) {
  if (
    req.body?.confirmDeletion !== true ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 100 ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  )
    return res
      .status(400)
      .json({ message: 'Select 1–100 unique accounts and explicitly confirm permanent deletion.' });
  if (ids.includes(Number(req.user.sub)))
    return res
      .status(400)
      .json({ message: 'You cannot delete your own signed-in account. No accounts were deleted.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const targets = (
      await client.query(
        'SELECT id,public_id,full_name,email FROM users WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',
        [ids],
      )
    ).rows;
    if (targets.length !== ids.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message:
          'An account no longer exists. Refresh the list before deleting. No accounts were deleted.',
      });
    }
    // Sending/deleting messages also locks this row. Recheck after taking the
    // lock, so a newly sent message can never be erased as an empty thread.
    await client.query(
      'SELECT id FROM chat_conversations WHERE tenant_id=ANY($1::bigint[]) OR owner_id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',
      [ids],
    );
    const dependencies = (await client.query(dependencyQuery, [ids])).rows;
    const teamLinks = await require('../property-team/linked-records').userCounts(client,ids);
    for (const row of dependencies) row.linked_records.push(...Object.entries(teamLinks.get(Number(row.id)) || {}).filter(([,count])=>count>0).map(([key])=>key));
    const blocked = dependencies
      .filter((row) => row.linked_records.length)
      .map((row) => ({
        ...targets.find((user) => Number(user.id) === Number(row.id)),
        linkedRecords: row.linked_records,
      }));
    if (blocked.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message:
          'Some selected accounts have linked records and cannot be deleted. Deactivate them or resolve the links first. No accounts were deleted.',
        code: 'USER_HAS_LINKED_RECORDS',
        blockedUsers: blocked,
      });
    }
    await client.query(
      `DELETE FROM chat_conversations c WHERE (c.tenant_id=ANY($1::bigint[]) OR c.owner_id=ANY($1::bigint[]))
       AND NOT EXISTS(SELECT 1 FROM chat_messages history WHERE history.conversation_id=c.id)
       AND EXISTS(SELECT 1 FROM chat_inbox_state inbox WHERE inbox.conversation_id=c.id
         AND inbox.user_id=ANY($1::bigint[]) AND inbox.user_id IN(c.tenant_id,c.owner_id)
         AND inbox.deleted_at IS NOT NULL)`,
      [ids],
    );
    // Personal waitlist/inbox/session rows already use ON DELETE CASCADE.
    const deleted = (
      await client.query('DELETE FROM users WHERE id=ANY($1::bigint[]) RETURNING id', [ids])
    ).rows;
    if (deleted.length !== ids.length) throw new Error('Account selection changed.');
    await client.query('COMMIT');
    if (req.method === 'DELETE') return res.status(204).end();
    return res.json({ deletedIds: deleted.map((user) => user.id) });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    const linkedRecordConflict = ['23503', '23001'].includes(error.code);
    res.status(linkedRecordConflict ? 409 : 503).json({
      ...(linkedRecordConflict ? { code: 'USER_HAS_LINKED_RECORDS' } : {}),
      message: linkedRecordConflict
        ? 'An account is linked to other records and cannot be deleted. No accounts were deleted.'
        : 'Deletion could not be confirmed. Refresh the accounts list before trying again.',
    });
  } finally {
    client?.release();
  }
}
router.post('/bulk-delete', authenticateToken, authorize('users:manage'), userSelection(db,'body'), (req, res) =>
  removeUsers(req, res, req.body?.userIds),
);
router.delete('/:id', authenticateToken, authorize('users:manage'), userParam(db,{confirmDeletion:true}), (req, res) =>
  removeUsers(req, res, /^\d+$/.test(req.params.id) ? [Number(req.params.id)] : []),
);
module.exports = { router, dependencyQuery, deletionCheckQuery };

const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const router = express.Router();
const validId = (value) => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

router.use(authenticateToken, async (req, res, next) => {
  if (!['tenant', 'owner'].includes(req.user.role)) return res.status(403).json({ message: 'Messaging is available to tenants and owners.' });
  try {
    const account = await db.query('SELECT 1 FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE', [req.user.sub, req.user.role]);
    if (!account.rowCount) return res.status(403).json({ message: 'An active account is required to use messaging.' });
    next();
  } catch (error) { next(error); }
});

// Owners contact their applicants/tenants; tenants may also contact approved property owners.
function contactsQuery(user) {
  const tenant = user.role === 'tenant';
  return `SELECT u.id, u.full_name, u.role, u.profile_image
    FROM users u WHERE u.is_active=TRUE AND u.role='${tenant ? 'owner' : 'tenant'}'
    AND (
      ${tenant ? "EXISTS (SELECT 1 FROM boarding_houses bh WHERE bh.owner_id=u.id AND bh.status='approved') OR" : ''}
      EXISTS (SELECT 1 FROM chat_conversations c WHERE c.tenant_id=${tenant ? '$1' : 'u.id'} AND c.owner_id=${tenant ? 'u.id' : '$1'})
      OR EXISTS (SELECT 1 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE b.tenant_id=${tenant ? '$1' : 'u.id'} AND bh.owner_id=${tenant ? 'u.id' : '$1'})
      OR EXISTS (SELECT 1 FROM visit_requests vr JOIN rooms r ON r.id=vr.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
        WHERE vr.tenant_id=${tenant ? '$1' : 'u.id'} AND bh.owner_id=${tenant ? 'u.id' : '$1'})
    )`;
}

router.get('/contacts', async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const result = await db.query(`${contactsQuery(req.user)} AND u.full_name ILIKE $2 ORDER BY u.full_name, u.id LIMIT 100`, [req.user.sub, `%${query}%`]);
    res.json(result.rows);
  } catch (error) { next(error); }
});

router.get('/conversations', async (req, res, next) => {
  try {
    const result = await db.query(`SELECT c.id, u.id AS contact_id, u.full_name AS contact_name, u.role AS contact_role,
      u.profile_image AS contact_photo, latest.body AS last_message, latest.sender_id AS last_sender_id,
      latest.created_at AS last_message_at, c.updated_at,
      CASE WHEN c.tenant_id=$1 THEN c.owner_last_read_id ELSE c.tenant_last_read_id END AS recipient_last_read_id,
      (SELECT count(*)::int FROM chat_messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1
        AND m.id>CASE WHEN c.tenant_id=$1 THEN c.tenant_last_read_id ELSE c.owner_last_read_id END) AS unread_count
      FROM chat_conversations c
      JOIN users u ON u.id=CASE WHEN c.tenant_id=$1 THEN c.owner_id ELSE c.tenant_id END
      LEFT JOIN LATERAL (SELECT body, sender_id, created_at FROM chat_messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) latest ON TRUE
      WHERE c.tenant_id=$1 OR c.owner_id=$1 ORDER BY c.updated_at DESC, c.id DESC`, [req.user.sub]);
    res.json(result.rows);
  } catch (error) { next(error); }
});

router.post('/conversations', async (req, res, next) => {
  const contactId = validId(req.body.contactId);
  if (!contactId || contactId === Number(req.user.sub)) return res.status(400).json({ message: 'Choose a tenant or owner to message.' });
  try {
    const contact = await db.query(`${contactsQuery(req.user)} AND u.id=$2`, [req.user.sub, contactId]);
    if (!contact.rowCount) return res.status(403).json({ message: 'You can only contact a property owner or a tenant connected to your properties.' });
    const tenantId = req.user.role === 'tenant' ? req.user.sub : contactId;
    const ownerId = req.user.role === 'owner' ? req.user.sub : contactId;
    const result = await db.query(`INSERT INTO chat_conversations(tenant_id, owner_id) VALUES($1,$2)
      ON CONFLICT(tenant_id,owner_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id RETURNING id`, [tenantId, ownerId]);
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});

async function conversationAccess(req, res, next) {
  const id = validId(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid conversation.' });
  try {
    const result = await db.query('SELECT * FROM chat_conversations WHERE id=$1 AND (tenant_id=$2 OR owner_id=$2)', [id, req.user.sub]);
    if (!result.rowCount) return res.status(404).json({ message: 'Conversation not found.' });
    req.conversation = result.rows[0];
    next();
  } catch (error) { next(error); }
}

router.get('/conversations/:id/messages', conversationAccess, async (req, res, next) => {
  const after = req.query.after === undefined ? null : validId(req.query.after);
  const before = req.query.before === undefined ? null : validId(req.query.before);
  if ((req.query.after !== undefined && !after) || (req.query.before !== undefined && !before) || (after && before))
    return res.status(400).json({ message: 'Invalid message cursor.' });
  try {
    const values = [req.conversation.id];
    const cursor = after || before;
    if (cursor) values.push(cursor);
    const result = await db.query(`SELECT id, sender_id, body, created_at, client_message_id FROM chat_messages
      WHERE conversation_id=$1 ${cursor ? `AND id${after ? '>' : '<'}$2` : ''} ORDER BY id ${after ? 'ASC' : 'DESC'} LIMIT 50`, values);
    res.json(after ? result.rows : result.rows.reverse());
  } catch (error) { next(error); }
});

router.post('/conversations/:id/messages', conversationAccess, async (req, res, next) => {
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  const clientMessageId = req.body.clientMessageId;
  if (!body || body.length > 5000 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(clientMessageId)))
    return res.status(400).json({ message: 'Enter a message between 1 and 5,000 characters.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const inserted = await client.query(`INSERT INTO chat_messages(conversation_id,sender_id,body,client_message_id) VALUES($1,$2,$3,$4)
      ON CONFLICT(conversation_id,client_message_id) DO NOTHING RETURNING id,sender_id,body,created_at,client_message_id`, [req.conversation.id, req.user.sub, body, clientMessageId]);
    const message = inserted.rows[0] || (await client.query('SELECT id,sender_id,body,created_at,client_message_id FROM chat_messages WHERE conversation_id=$1 AND client_message_id=$2 AND sender_id=$3', [req.conversation.id, clientMessageId, req.user.sub])).rows[0];
    if (!message || message.body !== body) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This message identifier was already used. Try sending a new message.' });
    }
    if (inserted.rowCount) await client.query('UPDATE chat_conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=$1', [req.conversation.id]);
    await client.query('COMMIT');
    res.status(201).json(message);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { if (client) client.release(); }
});

router.post('/conversations/:id/read', conversationAccess, async (req, res, next) => {
  const lastMessageId = validId(req.body.lastMessageId);
  if (!lastMessageId) return res.status(400).json({ message: 'Choose a valid message to mark as read.' });
  try {
    const field = Number(req.conversation.tenant_id) === Number(req.user.sub) ? 'tenant_last_read_id' : 'owner_last_read_id';
    const result = await db.query(`UPDATE chat_conversations SET ${field}=GREATEST(${field},$2)
      WHERE id=$1 AND EXISTS(SELECT 1 FROM chat_messages WHERE conversation_id=$1 AND id=$2) RETURNING id`, [req.conversation.id, lastMessageId]);
    if (!result.rowCount) return res.status(400).json({ message: 'Message not found in this conversation.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.use((error, req, res, next) => {
  console.error('Messaging request failed:', error.message);
  res.status(500).json({ message: 'Could not complete the messaging request. Please try again.' });
});
module.exports = router;

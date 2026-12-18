const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { db } = require('../../shared/http-helpers');
const { messagePhotos } = require('./message-photos');
const { attachVideo, withVideos } = require('./message-videos');
const { revise, revisionFields, messageContext, replyTarget, changedMessages } = require('./message-revisions');
const { publicUserId } = require('../../shared/public-user-id');
const { accountTypeSql } = require('../../shared/account-type');
const { tenantRecord } = require('./message-record');
const router = express.Router();
const validId = (value) => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

router.use(authenticateToken, async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['tenant', 'owner'].includes(req.user.role)) return res.status(403).json({ message: 'Messaging is available to tenants and owners.' });
  try {
    const account = await db.query('SELECT 1 FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE', [req.user.sub, req.user.role]);
    if (!account.rowCount) return res.status(403).json({ message: 'An active account is required to use messaging.' });
    next();
  } catch (error) { next(error); }
});

// Directory access is independent of leases, bookings, or property ownership.
function contactsQuery() {
  return `SELECT u.id, u.public_id, u.full_name, u.role, ${accountTypeSql}, u.profile_image
    FROM users u WHERE u.is_active=TRUE AND u.role IN ('tenant','owner') AND u.id<>$1
      AND (u.role<>'owner' OR u.owner_verification_status='approved')`;
}

router.get('/contacts', async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const result = await db.query(`${contactsQuery()} AND u.full_name ILIKE $2 ORDER BY u.full_name, u.id LIMIT 100`, [req.user.sub, `%${query}%`]);
    res.json(result.rows);
  } catch (error) { next(error); }
});

// Resolve one recipient for a browse-page composer without creating a chat.
router.get('/contacts/:id', async (req, res, next) => {
  const contactId = publicUserId(req.params.id);
  if (!contactId) return res.status(400).json({ message: 'Choose a valid recipient.' });
  try {
    const result = await db.query(`${contactsQuery()} AND u.public_id=$2::uuid`, [req.user.sub, contactId]);
    if (!result.rowCount) return res.status(404).json({ message: 'This recipient is not available for messaging.' });
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});

router.get('/conversations', async (req, res, next) => {
  try {
    const result = await db.query(`SELECT c.id, u.id AS contact_id, u.public_id AS contact_public_id, u.full_name AS contact_name, u.role AS contact_role,
      ${accountTypeSql}, u.profile_image AS contact_photo, latest.body AS last_message, latest.sender_id AS last_sender_id,
      latest.created_at AS last_message_at, c.updated_at, (s.archived_at IS NOT NULL) AS is_archived,
      CASE WHEN c.tenant_id=$1 THEN c.owner_last_read_id ELSE c.tenant_last_read_id END AS recipient_last_read_id,
      (SELECT count(*)::int FROM chat_messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1 AND m.unsent_at IS NULL
        AND m.id>GREATEST(COALESCE(s.deleted_through_id,0),CASE WHEN c.tenant_id=$1 THEN c.tenant_last_read_id ELSE c.owner_last_read_id END)) AS unread_count
      FROM chat_conversations c
      JOIN users u ON u.id=CASE WHEN c.tenant_id=$1 THEN c.owner_id ELSE c.tenant_id END
      LEFT JOIN chat_inbox_state s ON s.conversation_id=c.id AND s.user_id=$1
      LEFT JOIN LATERAL (SELECT body, sender_id, created_at FROM chat_messages WHERE conversation_id=c.id
        AND id>COALESCE(s.deleted_through_id,0) ORDER BY id DESC LIMIT 1) latest ON TRUE
      WHERE (c.tenant_id=$1 OR c.owner_id=$1) AND s.deleted_at IS NULL ORDER BY c.updated_at DESC, c.id DESC`, [req.user.sub]);
    res.json(result.rows);
  } catch (error) { next(error); }
});

router.post('/conversations', async (req, res, next) => {
  const contactReference = publicUserId(req.body?.contactId);
  if (!contactReference) return res.status(400).json({ message: 'Choose a tenant or owner using their public user ID.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const contact = await client.query(`${contactsQuery()} AND u.public_id=$2::uuid`, [req.user.sub, contactReference]);
    if (!contact.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'This recipient is not available for messaging.' });
    }
    const contactId = Number(contact.rows[0].id);
    const self = Number(req.user.sub);
    const pair = req.user.role !== contact.rows[0].role
      ? (req.user.role === 'tenant' ? [self,contactId] : [contactId,self])
      : [Math.min(self,contactId),Math.max(self,contactId)];
    const result = await client.query(`INSERT INTO chat_conversations(tenant_id, owner_id) VALUES($1,$2)
      ON CONFLICT(tenant_id,owner_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id RETURNING id`, pair);
    await client.query('UPDATE chat_inbox_state SET deleted_at=NULL,archived_at=NULL WHERE conversation_id=$1 AND user_id=$2', [result.rows[0].id,self]);
    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { client?.release(); }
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

router.patch('/conversations/:id', conversationAccess, async (req, res, next) => {
  if (typeof req.body?.archived !== 'boolean') return res.status(400).json({ message: 'Choose whether to archive or restore this conversation.' });
  try {
    await db.query(`INSERT INTO chat_inbox_state(conversation_id,user_id,archived_at)
      VALUES($1,$2,CASE WHEN $3::boolean THEN CURRENT_TIMESTAMP ELSE NULL END)
      ON CONFLICT(conversation_id,user_id) DO UPDATE SET archived_at=EXCLUDED.archived_at`,
      [req.conversation.id,req.user.sub,req.body.archived]);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.delete('/conversations/:id', conversationAccess, async (req, res, next) => {
  if (req.body?.confirmDeletion !== true) return res.status(400).json({ message: 'Confirm that you want to delete this conversation from your account.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    await client.query('SELECT id FROM chat_conversations WHERE id=$1 FOR UPDATE', [req.conversation.id]);
    await client.query(`INSERT INTO chat_inbox_state(conversation_id,user_id,deleted_at,deleted_through_id)
      SELECT $1::bigint,$2::bigint,CURRENT_TIMESTAMP,COALESCE(MAX(id),0) FROM chat_messages WHERE conversation_id=$1
      ON CONFLICT(conversation_id,user_id) DO UPDATE SET deleted_at=EXCLUDED.deleted_at,
        deleted_through_id=GREATEST(chat_inbox_state.deleted_through_id,EXCLUDED.deleted_through_id),archived_at=NULL`, [req.conversation.id,req.user.sub]);
    await client.query('COMMIT');
    res.status(204).end();
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { client?.release(); }
});

router.get('/conversations/:id/messages', conversationAccess, async (req, res, next) => {
  const after = req.query.after === undefined ? null : validId(req.query.after);
  const before = req.query.before === undefined ? null : validId(req.query.before);
  const loadedFrom = req.query.loadedFrom === undefined ? null : validId(req.query.loadedFrom);
  if ((req.query.after !== undefined && !after) || (req.query.before !== undefined && !before) || (after && before))
    return res.status(400).json({ message: 'Invalid message cursor.' });
  if (req.query.loadedFrom !== undefined && (!after || !loadedFrom || loadedFrom > after))
    return res.status(400).json({ message: 'Invalid loaded message range.' });
  try {
    const values = [req.conversation.id,req.user.sub];
    const cursor = after || before;
    if (cursor) values.push(cursor);
    const result = await db.query(`SELECT ${revisionFields}, sender_id, photos, created_at, client_message_id FROM chat_messages
      WHERE conversation_id=$1 AND id>COALESCE((SELECT deleted_through_id FROM chat_inbox_state WHERE conversation_id=$1 AND user_id=$2),0)
      ${cursor ? `AND id${after ? '>' : '<'}$3` : ''} ORDER BY id ${after ? 'ASC' : 'DESC'} LIMIT 50`, values);
    const history = await withVideos(db, after ? result.rows : result.rows.reverse(), 'chat');
    if (!loadedFrom) return res.json(await messageContext(db, 'chat', history, req.user));
    const { rows } = await db.query(`
      SELECT ${revisionFields}, sender_id, created_at, client_message_id, TRUE AS update_only FROM chat_messages m
      WHERE conversation_id=$1 AND ${changedMessages('chat')} AND id BETWEEN $4 AND $3
        AND id>COALESCE((SELECT deleted_through_id FROM chat_inbox_state WHERE conversation_id=$1 AND user_id=$2),0)
      ORDER BY id`, [...values, loadedFrom]);
    res.json(await messageContext(db, 'chat', [...rows, ...history], req.user));
  } catch (error) { next(error); }
});

router.post('/conversations/:id/messages', conversationAccess, async (req, res, next) => {
  const body = (typeof req.body?.body === 'string' ? req.body.body.trim() : '') || (req.body?.videoId ? 'Video' : req.body?.photos?.length ? 'Photo' : '');
  const clientMessageId = req.body?.clientMessageId;
  if ((!body && !req.body?.videoId && !req.body?.photos?.length) || body.length > 5000 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(clientMessageId)))
    return res.status(400).json({ message: 'Enter a message between 1 and 5,000 characters.' });
  let client;
  try {
    const photos = await messagePhotos(req.body?.photos);
    client = await db.connect();
    await client.query('BEGIN');
    await client.query('SELECT id FROM chat_conversations WHERE id=$1 FOR UPDATE', [req.conversation.id]);
    const peerId = Number(req.conversation.tenant_id) === Number(req.user.sub) ? req.conversation.owner_id : req.conversation.tenant_id;
    const peer = await client.query("SELECT 1 FROM users WHERE id=$1 AND is_active=TRUE AND role IN ('tenant','owner')", [peerId]);
    if (!peer.rowCount) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This recipient is not available for messaging.' });
    }
    const replyTo = await replyTarget(client, 'chat', req.conversation.id, req.body?.replyToId, req.user);
    const record = req.body.record ? await tenantRecord(client, req.user, req.body.record, peerId) : null;
    const fields = `${revisionFields},sender_id,photos,created_at,client_message_id,reply_to_id,record_context`;
    const inserted = await client.query(`INSERT INTO chat_messages(conversation_id,sender_id,body,client_message_id,photos,reply_to_id,record_context) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)
      ON CONFLICT(conversation_id,client_message_id) DO NOTHING RETURNING ${fields}`, [req.conversation.id, req.user.sub, body, clientMessageId, JSON.stringify(photos), replyTo, record]);
    const message = inserted.rows[0] || (await client.query(`SELECT ${fields} FROM chat_messages WHERE conversation_id=$1 AND client_message_id=$2 AND sender_id=$3`, [req.conversation.id, clientMessageId, req.user.sub])).rows[0];
    if (!message || message.record_context?.kind !== record?.kind || message.record_context?.id !== record?.id ||
        message.body !== body || JSON.stringify(message.photos) !== JSON.stringify(photos) || (Number(message.reply_to_id) || null) !== replyTo) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This message identifier was already used. Try sending a new message.' });
    }
    await attachVideo(client, req.body?.videoId, req.user.sub, 'chat', message.id, !!inserted.rowCount);
    if (inserted.rowCount) {
      await client.query('UPDATE chat_conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=$1', [req.conversation.id]);
      // Only a new message resurfaces chats. Retry IDs do not undo a deletion.
      await client.query('UPDATE chat_inbox_state SET deleted_at=NULL,archived_at=NULL WHERE conversation_id=$1', [req.conversation.id]);
    }
    const [response] = await messageContext(client, 'chat', await withVideos(client, [message], 'chat'), req.user);
    await client.query('COMMIT');
    res.status(201).json(response);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally { if (client) client.release(); }
});

for (const [method, action] of [['patch', 'edit'], ['delete', 'unsend'], ['put', 'react']]) {
  const suffix = action === 'react' ? '/reaction' : '';
  router[method]('/conversations/:id/messages/:messageId' + suffix, conversationAccess, async (req, res, next) => {
    let client;
    try {
      client = await db.connect();
      await client.query('BEGIN');
      await client.query('SELECT id FROM chat_conversations WHERE id=$1 FOR UPDATE', [req.conversation.id]);
      const result = await revise(client, 'chat', req.conversation.id, req.params.messageId, req.user, action, req.body);
      await client.query('COMMIT');
      res.json(result);
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      next(error);
    } finally { client?.release(); }
  });
}

router.post('/conversations/:id/read', conversationAccess, async (req, res, next) => {
  const lastMessageId = validId(req.body?.lastMessageId);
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
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: error.message });
  console.error('Messaging request failed:', error.message);
  res.status(500).json({ message: 'Could not complete the messaging request. Please try again.' });
});
module.exports = router;

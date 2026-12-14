const express = require('express');
const { authenticateToken } = require('../../shared/auth');
const { accountTypeSql } = require('../../shared/account-type');
const { db } = require('../../shared/http-helpers');
const { rateLimit } = require('../invitations/invitation-mail');
const { messagePhotos } = require('../messages/message-photos');
const { attachVideo, withVideos } = require('../messages/message-videos');
const { revise, messageContext, replyTarget } = require('../messages/message-revisions');
const router = express.Router();
const categories = new Set([
  'account',
  'payments',
  'booking_lease',
  'property',
  'technical',
  'other',
]);
const statuses = new Set(['open', 'in_progress', 'resolved']);
const id = (value) =>
  /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
const uuid = (value) =>
  typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
router.use(authenticateToken, async (req, res, next) => {
  try {
    if (!['tenant', 'owner', 'admin'].includes(req.user.role))
      throw fail('Support is available to tenants, owners and administrators.', 403);
    const account = await db.query(
      'SELECT id FROM users WHERE id=$1 AND role=$2 AND is_active=TRUE',
      [req.user.sub, req.user.role],
    );
    if (!account.rowCount) throw fail('An active account is required.', 403);
    res.set('Cache-Control', 'no-store');
    next();
  } catch (error) {
    next(error);
  }
});
function reference(value) {
  return value?.public_reference || 'Support request';
}
async function ticket(client, ticketId, user, lock = false) {
  if (!id(ticketId)) throw fail('Choose a valid support request.');
  const result = await client.query(
    `SELECT * FROM support_tickets WHERE id=$1 AND ($3::boolean OR requester_id=$2)${lock ? ' FOR UPDATE' : ''}`,
    [ticketId, user.sub, user.role === 'admin'],
  );
  if (!result.rowCount) throw fail('Support request not found.', 404);
  return result.rows[0];
}
// Related references are validated against the requester's records, never a supplied owner ID.
async function relatedRecords(client, user) {
  return (
    await client.query(
      `
    SELECT 'booking' AS type,b.id,COALESCE(b.booking_reference,'Booking')||' · '||r.room_number AS label
    FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id
    WHERE ($2='tenant' AND b.tenant_id=$1) OR ($2='owner' AND h.owner_id=$1)
    UNION ALL SELECT 'payment',p.id,COALESCE(to_jsonb(p)->>'public_reference','Payment')||' · '||r.room_number
    FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN rooms r ON r.id=b.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id
    WHERE ($2='tenant' AND b.tenant_id=$1) OR ($2='owner' AND h.owner_id=$1)
    UNION ALL SELECT 'lease',l.id,COALESCE(to_jsonb(l)->>'public_reference','Lease')||' · '||r.room_number
    FROM leases l JOIN rooms r ON r.id=l.room_id JOIN boarding_houses h ON h.id=r.boarding_house_id
    WHERE ($2='tenant' AND l.tenant_id=$1) OR ($2='owner' AND h.owner_id=$1)
    UNION ALL SELECT 'property',h.id,h.name FROM boarding_houses h WHERE h.owner_id=$1 AND $2='owner'
    ORDER BY type,id DESC`,
      [user.sub, user.role],
    )
  ).rows;
}
router.get('/related-records', async (req, res, next) => {
  try {
    res.json(await relatedRecords(db, req.user));
  } catch (error) {
    next(error);
  }
});
router.get('/recipients', rateLimit(60, 60 * 1000), async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') throw fail('Only administrators can search support recipients.', 403);
    if (req.query.q !== undefined && typeof req.query.q !== 'string') throw fail('Enter a name or email.');
    const query = (req.query.q || '').trim();
    if (query.length > 100) throw fail('Keep the recipient search within 100 characters.');
    if (query.length < 2) return res.json([]);
    const result = await db.query(
      `SELECT id,public_id,full_name,email,role,${accountTypeSql} FROM users
       WHERE is_active=TRUE AND role IN ('tenant','owner')
       AND (strpos(lower(COALESCE(full_name,'')),lower($1))>0 OR strpos(lower(COALESCE(email,'')),lower($1))>0)
       ORDER BY lower(full_name),id LIMIT 25`,
      [query],
    );
    res.json(result.rows);
  } catch (error) { next(error); }
});
router.get('/', async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT t.*,u.full_name AS requester_name,${accountTypeSql},u.profile_image AS requester_photo,
      (s.archived_at IS NOT NULL) AS is_archived,
      COALESCE((SELECT sender_role='admin' FROM support_messages WHERE ticket_id=t.id ORDER BY id LIMIT 1),FALSE) AS initiated_by_support,
      COALESCE((SELECT count(*)::int FROM support_messages m WHERE m.ticket_id=t.id AND m.sender_id<>$1
      AND NOT m.internal AND m.unsent_at IS NULL AND m.id>COALESCE(s.last_message_id,0)),0) AS unread_count,
      (SELECT body FROM support_messages m WHERE m.ticket_id=t.id AND NOT m.internal ORDER BY m.id DESC LIMIT 1) AS last_message
      FROM support_tickets t JOIN users u ON u.id=t.requester_id LEFT JOIN support_reads s ON s.ticket_id=t.id AND s.user_id=$1
      WHERE ($2::boolean OR t.requester_id=$1) AND s.deleted_at IS NULL ORDER BY t.updated_at DESC,t.id DESC`,
      [req.user.sub, req.user.role === 'admin'],
    );
    res.json(result.rows.map(({ account_type, ...row }) => ({
      ...row,
      requester_role: account_type,
      reference: reference(row),
    })));
  } catch (error) {
    next(error);
  }
});
router.get('/:id', async (req, res, next) => {
  try {
    const row = await ticket(db, req.params.id, req.user);
    const state = await db.query('SELECT archived_at FROM support_reads WHERE ticket_id=$1 AND user_id=$2',[row.id,req.user.sub]);
    row.is_archived=Boolean(state.rows[0]?.archived_at);
    const messages = (
      await db.query(
        `SELECT m.*,u.full_name AS sender_name FROM support_messages m JOIN users u ON u.id=m.sender_id
      WHERE ticket_id=$1 AND ($2::boolean OR NOT internal) ORDER BY m.id`,
        [row.id, req.user.role === 'admin'],
      )
    ).rows;
    const history = await messageContext(db, 'support', await withVideos(db, messages, 'support'), req.user);
    res.json({ ...row, reference: reference(row), initiated_by_support: messages[0]?.sender_role === 'admin', messages: history });
  } catch (error) {
    next(error);
  }
});
async function photos(value = []) {
  return messagePhotos(value);
}
async function notify(client, row, event, actor, initialContact = false) {
  if (event.internal) return;
  const text =
    actor.role === 'admin'
      ? `${reference(row)}: ${event.to_status ? 'Support status: ' + event.to_status.replaceAll('_', ' ') : initialContact ? 'New message from KALIrent Support' : 'New reply from KALIrent Support'} · ${row.subject}`
      : `${reference(row)}: ${event.from_status === 'resolved' ? 'Request reopened' : 'New support message'} · ${row.subject}`;
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
    SELECT u.id,$1,'support',$2,$3,$4::jsonb FROM users u WHERE u.is_active=TRUE AND u.id<>$5
    AND (($6::boolean AND u.id=$7) OR (NOT $6::boolean AND u.role='admin'))
    ON CONFLICT(recipient_id,event_key) DO NOTHING`,
    [
      'support:' + event.id,
      row.id,
      text,
      JSON.stringify({ type: 'support', recordId: Number(row.id), eventId: Number(event.id) }),
      actor.sub,
      actor.role === 'admin',
      row.requester_id,
    ],
  );
}
async function event(client, row, actor, body, imageList, from = null, to = null, initialContact = false, replyTo = null) {
  const result = await client.query(
    `INSERT INTO support_messages(ticket_id,sender_id,sender_role,client_request_id,body,photos,internal,from_status,to_status,reply_to_id)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10) RETURNING *`,
    [
      row.id,
      actor.sub,
      actor.role,
      body.clientRequestId,
      body.message?.trim() || '',
      JSON.stringify(imageList),
      body.internal === true,
      from,
      to,
      replyTo,
    ],
  );
  await attachVideo(client, body.videoId, actor.sub, 'support', result.rows[0].id, true);
  if (body.internal !== true) await client.query(
    'UPDATE support_reads SET archived_at=NULL,deleted_at=NULL WHERE ticket_id=$1', [row.id],
  );
  await notify(client, row, result.rows[0], actor, initialContact);
  return result.rows[0];
}
async function transaction(work, res, next) {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    res.status(result.code || 200).json(result.body);
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
}
router.post('/', rateLimit(20, 60 * 60 * 1000), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (req.user.role === 'admin')
      throw fail('Administrators reply through the support inbox.', 403);
    if (b.recipientId !== undefined)
      throw fail('Only administrators can select a support recipient.', 403);
    if (
      !uuid(b.clientRequestId) ||
      typeof b.subject !== 'string' ||
      b.subject.trim().length < 3 ||
      b.subject.length > 120 ||
      !categories.has(b.category) ||
      typeof b.message !== 'string' ||
      b.message.trim().length < 10 ||
      b.message.length > 4000 ||
      b.internal
    )
      throw fail(
        'Enter a subject (3–120 characters), category and description (10–4,000 characters).',
      );
    const imageList = await photos(b.photos);
    await transaction(
      async (client) => {
        // Serialize duplicate submissions before inserting the ticket and its initial message.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          req.user.sub + ':' + b.clientRequestId,
        ]);
        const old = (
          await client.query(
            'SELECT * FROM support_tickets WHERE requester_id=$1 AND client_request_id=$2',
            [req.user.sub, b.clientRequestId],
          )
        ).rows[0];
        if (old) {
          const existing=(await client.query('SELECT id FROM support_messages WHERE ticket_id=$1 AND sender_id=$2 AND client_request_id=$3',[old.id,req.user.sub,b.clientRequestId])).rows[0];
          if(existing) await attachVideo(client,b.videoId,req.user.sub,'support',existing.id,false);
          return { body: { id: Number(old.id), public_reference: old.public_reference, reference: reference(old) } };
        }
        let related = null;
        if (b.relatedType != null || b.relatedId != null) {
          related = (await relatedRecords(client, req.user)).find(
            (row) => row.type === b.relatedType && Number(row.id) === Number(b.relatedId),
          );
          if (!related) throw fail('Choose one of your own related records.');
        }
        const row = (
          await client.query(
            `INSERT INTO support_tickets(requester_id,client_request_id,subject,category,related_type,related_id,related_label)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
            [
              req.user.sub,
              b.clientRequestId,
              b.subject.trim(),
              b.category,
              related?.type || null,
              related?.id || null,
              related?.label || null,
            ],
          )
        ).rows[0];
        await event(client, row, req.user, b, imageList);
        return { code: 201, body: { id: Number(row.id), public_reference: row.public_reference, reference: reference(row) } };
      },
      res,
      next,
    );
  } catch (error) {
    next(error);
  }
});
router.post('/contact-user', rateLimit(20, 60 * 60 * 1000), async (req, res, next) => {
  try {
    if (req.user.role !== 'admin') throw fail('Only administrators can start a support conversation with a user.', 403);
    const b = req.body || {};
    if (!id(b.recipientId) || !uuid(b.clientRequestId) || typeof b.subject !== 'string' ||
        b.subject.trim().length < 3 || b.subject.length > 120 || !categories.has(b.category) ||
        typeof b.message !== 'string' || b.message.trim().length < 10 || b.message.length > 4000 ||
        b.internal || b.relatedType != null || b.relatedId != null)
      throw fail('Choose a user, subject (3–120 characters), category and message (10–4,000 characters).');
    const imageList = await photos(b.photos);
    await transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [req.user.sub + ':' + b.clientRequestId]);
      const old = (await client.query(
        `SELECT t.* FROM support_tickets t JOIN support_messages m ON m.ticket_id=t.id
         AND m.client_request_id=t.client_request_id WHERE m.sender_id=$1 AND t.client_request_id=$2
         AND m.id=(SELECT min(id) FROM support_messages WHERE ticket_id=t.id)
         ORDER BY t.id LIMIT 1`, [req.user.sub, b.clientRequestId],
      )).rows[0];
      if (old) {
        if (Number(old.requester_id) !== Number(b.recipientId))
          throw fail('This message was already sent to a different user. Start a new message.', 409);
        const existing = (await client.query('SELECT id FROM support_messages WHERE ticket_id=$1 AND sender_id=$2 AND client_request_id=$3', [old.id, req.user.sub, b.clientRequestId])).rows[0];
        if (existing) await attachVideo(client, b.videoId, req.user.sub, 'support', existing.id, false);
        return { body: { id: Number(old.id), public_reference: old.public_reference, reference: reference(old) } };
      }
      const recipient = await client.query(
        "SELECT id FROM users WHERE id=$1 AND is_active=TRUE AND role IN ('tenant','owner') FOR SHARE", [b.recipientId],
      );
      if (!recipient.rowCount) throw fail('Choose an active tenant or owner.', 400);
      const row = (await client.query(
        `INSERT INTO support_tickets(requester_id,client_request_id,subject,category)
         VALUES($1,$2,$3,$4) ON CONFLICT(requester_id,client_request_id) DO NOTHING RETURNING *`,
        [recipient.rows[0].id, b.clientRequestId, b.subject.trim(), b.category],
      )).rows[0];
      if (!row) throw fail('This request identifier is already in use. Start a new message.', 409);
      await event(client, row, req.user, b, imageList, null, null, true);
      return { code: 201, body: { id: Number(row.id), public_reference: row.public_reference, reference: reference(row) } };
    }, res, next);
  } catch (error) { next(error); }
});
router.post('/:id/messages', rateLimit(120, 60 * 60 * 1000), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (
      !uuid(b.clientRequestId) ||
      typeof b.message !== 'string' ||
      !b.message.trim() ||
      b.message.length > 4000
    )
      throw fail('Enter a message of 1–4,000 characters.');
    if (b.internal && req.user.role !== 'admin')
      throw fail('Only administrators can write private notes.', 403);
    const imageList = await photos(b.photos);
    await transaction(
      async (client) => {
        const row = await ticket(client, req.params.id, req.user, true);
        const old = (
          await client.query(
            'SELECT id, reply_to_id FROM support_messages WHERE ticket_id=$1 AND sender_id=$2 AND client_request_id=$3',
            [row.id, req.user.sub, b.clientRequestId],
          )
        ).rows[0];
        if (old) {
          if (String(old.reply_to_id ?? '') !== String(b.replyToId ?? ''))
            throw fail('This message identifier was already used for a different reply.', 409);
          await attachVideo(client,b.videoId,req.user.sub,'support',old.id,false);
          return { body: { id: Number(old.id) } };
        }
        if (row.status === 'resolved')
          throw fail('Reopen this request before sending another reply.', 409);
        const replyTo = await replyTarget(client, 'support', row.id, b.replyToId, req.user, b.internal === true);
        const message = await event(client, row, req.user, b, imageList, null, null, false, replyTo);
        await client.query(
          'UPDATE support_tickets SET updated_at=NOW(),version=version+1 WHERE id=$1',
          [row.id],
        );
        return { body: { id: Number(message.id) } };
      },
      res,
      next,
    );
  } catch (error) {
    next(error);
  }
});
for (const [method, action] of [['patch', 'edit'], ['delete', 'unsend'], ['put', 'react']]) {
  const suffix = action === 'react' ? '/reaction' : '';
  router[method]('/:id/messages/:messageId' + suffix, (req, res, next) => transaction(async client => {
    const row = await ticket(client, req.params.id, req.user, true);
    return { body: await revise(client, 'support', row.id, req.params.messageId, req.user, action, req.body) };
  }, res, next));
}
router.patch('/:id/status', async (req, res, next) => {
  const b = req.body || {};
  if (!statuses.has(b.status) || !id(b.expectedVersion) || !uuid(b.clientRequestId))
    return next(fail('Choose a valid status and current request version.'));
  await transaction(
    async (client) => {
      const row = await ticket(client, req.params.id, req.user, true);
      const old = (
        await client.query(
          'SELECT id FROM support_messages WHERE ticket_id=$1 AND sender_id=$2 AND client_request_id=$3',
          [row.id, req.user.sub, b.clientRequestId],
        )
      ).rows[0];
      if (old) return { body: { id: Number(row.id) } };
      if (Number(row.version) !== Number(b.expectedVersion))
        throw fail('This request changed. Review the latest status and try again.', 409);
      if (req.user.role !== 'admin' && !(row.status === 'resolved' && b.status === 'open'))
        throw fail(
          'Only support administrators can change this status. You can reopen a resolved request.',
          403,
        );
      if (row.status === b.status) throw fail('Choose a different status.');
      await event(
        client,
        row,
        req.user,
        { clientRequestId: b.clientRequestId, message: '' },
        [],
        row.status,
        b.status,
      );
      await client.query(
        'UPDATE support_tickets SET status=$2,version=version+1,updated_at=NOW() WHERE id=$1',
        [row.id, b.status],
      );
      return { body: { id: Number(row.id), status: b.status } };
    },
    res,
    next,
  );
});
router.patch('/:id/inbox', async (req, res, next) => {
  if (req.user.role !== 'admin') return next(fail('Only administrators manage the support inbox.', 403));
  if (typeof req.body?.archived !== 'boolean' || req.body?.confirmAction !== true)
    return next(fail('Confirm archiving or restoring this conversation.'));
  await transaction(async client => {
    const row = await ticket(client, req.params.id, req.user, true);
    await client.query(`INSERT INTO support_reads(ticket_id,user_id,archived_at) VALUES($1,$2,CASE WHEN $3 THEN NOW() END)
      ON CONFLICT(ticket_id,user_id) DO UPDATE SET archived_at=EXCLUDED.archived_at,deleted_at=NULL`,
      [row.id,req.user.sub,req.body.archived]);
    return {body:{id:Number(row.id),is_archived:req.body.archived}};
  },res,next);
});
router.delete('/:id/inbox', async (req, res, next) => {
  if (req.user.role !== 'admin') return next(fail('Only administrators manage the support inbox.', 403));
  if (req.body?.confirmDeletion !== true) return next(fail('Confirm removing this conversation from your inbox.'));
  await transaction(async client => {
    const row = await ticket(client, req.params.id, req.user, true);
    await client.query(`INSERT INTO support_reads(ticket_id,user_id,deleted_at) VALUES($1,$2,NOW())
      ON CONFLICT(ticket_id,user_id) DO UPDATE SET deleted_at=EXCLUDED.deleted_at,archived_at=NULL`, [row.id,req.user.sub]);
    return {body:{id:Number(row.id),removed:true}};
  },res,next);
});
router.post('/:id/read', async (req, res, next) => {
  await transaction(
    async (client) => {
      const row = await ticket(client, req.params.id, req.user);
      const last = req.body?.lastMessageId;
      if (!id(last)) throw fail('Choose the last message displayed.');
      const visible = await client.query(
        'SELECT id FROM support_messages WHERE ticket_id=$1 AND id=$2 AND ($3::boolean OR NOT internal)',
        [row.id, last, req.user.role === 'admin'],
      );
      if (!visible.rowCount) throw fail('Message not found.', 404);
      await client.query(
        `INSERT INTO support_reads(ticket_id,user_id,last_message_id) VALUES($1,$2,$3)
      ON CONFLICT(ticket_id,user_id) DO UPDATE SET last_message_id=GREATEST(support_reads.last_message_id,EXCLUDED.last_message_id)`,
        [row.id, req.user.sub, last],
      );
      await client.query(
        `UPDATE account_notifications SET read_at=COALESCE(read_at,NOW()) WHERE recipient_id=$1 AND kind='support' AND record_id=$2
      AND (target->>'eventId')::bigint<=$3`,
        [req.user.sub, row.id, last],
      );
      return { body: { read: true } };
    },
    res,
    next,
  );
});
module.exports = router;

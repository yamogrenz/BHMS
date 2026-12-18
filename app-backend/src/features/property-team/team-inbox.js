const { eligible, fail } = require('./access');
const { consume } = require('../../shared/persistent-rate-limit');

// Use the same property, verification and permission rules for the composer,
// inbox and notifications. A read-only manager is still part of the audience.
const messagingManagers = `FROM property_memberships m JOIN users manager ON manager.id=m.manager_id
  WHERE m.property_id=bh.id AND m.owner_id=bh.owner_id AND m.manager_id<>bh.owner_id
    AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW())
    AND 'messages'=ANY(m.permissions) AND ${eligible('manager')} AND manager.email_verified_at IS NOT NULL`;
const hasManager = `EXISTS(SELECT 1 ${messagingManagers})`;

async function requireManager(client, propertyId, actorId, inquiryKey) {
  const manager = await client.query(`SELECT 1 FROM boarding_houses bh
    WHERE bh.id=$1 AND EXISTS(SELECT 1 ${messagingManagers} FOR SHARE OF m,manager)`, [propertyId]);
  if (manager.rowCount) return;
  // A successful send may have timed out just before access was removed.
  if (inquiryKey) {
    const previous = await client.query(`SELECT 1 FROM property_team_threads t
      JOIN property_team_messages msg ON msg.thread_id=t.id
      WHERE t.property_id=$1 AND t.tenant_id=$2 AND msg.actor_id=$2 AND msg.inquiry_key=$3`,
      [propertyId, actorId, inquiryKey]);
    if (previous.rowCount) return;
  }
  throw Object.assign(fail(409, 'The property team is unavailable. Message the owner privately.'), {code:'OWNER_ONLY'});
}

// Assignments and typing expire with messaging access, even before the next inbox refresh.
const active = alias => `${eligible(alias)} AND (${alias}.id=bh.owner_id OR
  (${alias}.email_verified_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM property_memberships m WHERE m.property_id=t.property_id AND m.owner_id=bh.owner_id
      AND m.manager_id=${alias}.id AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at>NOW())
      AND 'messages'=ANY(m.permissions) AND 'reply_messages'=ANY(m.permissions))))`;

const filters = {
  all: 'TRUE', unanswered: "status='unanswered'", mine: 'assigned_to_me',
  resolved: "status='resolved'", handling: "status='handling'", replied: "status='replied'",
};
async function list(db, req, threadId = null) {
  const staff = req.user.role !== 'tenant';
  const filter = threadId ? 'all' : req.query.filter || 'all';
  const page = threadId ? 1 : Number(req.query.page || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 ||
      typeof filter !== 'string' || !Object.hasOwn(filters,filter) || (!staff && filter !== 'all'))
    throw fail(400,'Choose a valid inbox filter and page.');
  const { rows } = await db.query(`WITH inbox AS (
    SELECT t.id,u.full_name AS tenant_name,last.created_at AS updated_at,last.id AS latest_id,
      left(last.body,120) AS preview,sender.full_name AS sender_name,
      CASE WHEN last.actor_id=t.tenant_id THEN 'Tenant' WHEN last.actor_id=bh.owner_id THEN 'Owner'
        WHEN last.actor_id IS NOT NULL THEN 'Manager' END AS sender_role
      ${staff ? `, handler.full_name AS handler_name,COALESCE(handler.id=$2,false) AS assigned_to_me,
      typing.full_name AS typing_name,
      CASE WHEN t.resolved_at IS NOT NULL THEN 'resolved'
        WHEN handler.id IS NOT NULL THEN 'handling'
        WHEN last.actor_id=t.tenant_id THEN 'unanswered'
        WHEN last.id IS NULL THEN 'new' ELSE 'replied' END AS status` : `, ${hasManager} AS has_manager`}
    FROM property_team_threads t JOIN users u ON u.id=t.tenant_id JOIN boarding_houses bh ON bh.id=t.property_id
    LEFT JOIN LATERAL (SELECT id,created_at,body,actor_id FROM property_team_messages
      WHERE thread_id=t.id AND unsent_at IS NULL ORDER BY id DESC LIMIT 1) last ON true
    LEFT JOIN users sender ON sender.id=last.actor_id
    ${staff ? `LEFT JOIN users handler ON handler.id=t.handler_id AND ${active('handler')}
      LEFT JOIN users typing ON typing.id=t.typing_id AND typing.id<>$2 AND t.typing_until>NOW() AND ${active('typing')}` : ''}
    WHERE t.property_id=$1 AND ($3::boolean OR t.tenant_id=$2) AND ($4::bigint IS NULL OR t.id=$4)
  ), counted AS (
    SELECT * ${staff && !threadId ? ", count(*) FILTER (WHERE status='unanswered') OVER () AS unanswered_count" : ''} FROM inbox
  ), selected AS (
    SELECT * FROM counted WHERE ${filters[filter]}
    ORDER BY updated_at DESC NULLS LAST,id DESC LIMIT 50 OFFSET $5
  )
  SELECT s.*,CASE WHEN inquiry.created_at >= COALESCE(recent.created_at,'-infinity') THEN inquiry.inquiry_room ELSE recent.room_number END AS room_number,
    CASE WHEN inquiry.created_at >= COALESCE(recent.created_at,'-infinity') THEN 'Inquiry' ELSE recent.source END AS source FROM selected s
  JOIN property_team_threads t ON t.id=s.id
  LEFT JOIN LATERAL (
    SELECT r.room_number,x.source,x.created_at FROM (
      SELECT room_id,created_at,'Lease' AS source FROM leases WHERE tenant_id=t.tenant_id
      UNION ALL SELECT room_id,created_at,'Booking' FROM bookings WHERE tenant_id=t.tenant_id
      UNION ALL SELECT room_id,created_at,'Visit' FROM visit_requests WHERE tenant_id=t.tenant_id
    ) x JOIN rooms r ON r.id=x.room_id WHERE r.boarding_house_id=t.property_id
    ORDER BY x.created_at DESC LIMIT 1
  ) recent ON true
  LEFT JOIN LATERAL (
    SELECT inquiry_room,created_at FROM property_team_messages
    WHERE thread_id=t.id AND inquiry_key IS NOT NULL AND unsent_at IS NULL ORDER BY id DESC LIMIT 1
  ) inquiry ON true
  ORDER BY s.updated_at DESC NULLS LAST,s.id DESC`,
  [req.params.propertyId,req.user.sub,staff,threadId,(page-1)*50]);
  return rows;
}

function staffOnly(req) {
  if (req.user.role !== 'owner') throw fail(403,'Only the property team can do that.');
}

// checkedThread locks the thread first. Two handlers cannot claim or answer the same snapshot.
async function checkState(client, req, thread, action) {
  const [state] = await list(client, req, thread.id);
  if (!state) throw fail(404,'Conversation not found.');
  if (state.handler_name && !state.assigned_to_me && !(thread.owner && action !== 'claim'))
    throw fail(409,'Another team member is handling this conversation.');
  if (action !== 'typing' && req.body?.latestId !== undefined &&
      String(req.body.latestId) !== String(state.latest_id))
    throw fail(409,'The conversation changed. Read the latest messages before continuing.');
  if (action === 'claim' && state.status === 'resolved') throw fail(409,'Reopen the conversation first.');
}

function register(router, db, route, transaction, checkedThread) {
  const root = '/:propertyId/threads/:threadId';
  router.post(root + '/handling', route(async req => {
    staffOnly(req);
    const action = req.body?.action;
    if (!['claim','release','resolve','reopen','typing'].includes(action)) throw fail(400,'Choose a conversation action.');
    if (!(await consume(db,'team-handling',req.user.sub,60,60000)).allowed) throw fail(429,'Please wait before trying again.');
    return transaction(db, async client => {
      const thread = await checkedThread(client,req,true);
      await checkState(client,req,thread,action);
      if (action === 'typing') {
        await client.query("UPDATE property_team_threads SET typing_id=$2,typing_until=NOW()+interval '7 seconds' WHERE id=$1",
          [thread.id,req.user.sub]);
      } else {
        if (action === 'reopen' && !thread.resolved_at || action === 'release' && !thread.handler_id)
          throw fail(409,'This conversation has already changed.');
        await client.query(`UPDATE property_team_threads SET handler_id=$2,
          resolved_at=CASE WHEN $3 THEN NOW() END,typing_id=NULL,typing_until=NULL WHERE id=$1`,
          [thread.id,action === 'claim' ? req.user.sub : null,action === 'resolve']);
      }
      return { id:thread.id };
    });
  }));
  router.get(root + '/notes', route(async req => {
    staffOnly(req);
    const thread = await checkedThread(db,req);
    const before = req.query.before || null;
    if (before && !/^[1-9]\d{0,14}$/.test(String(before))) throw fail(400,'Invalid note page.');
    return (await db.query(`SELECT n.id,n.body,n.created_at,u.full_name AS author
      FROM property_team_notes n LEFT JOIN users u ON u.id=n.actor_id
      WHERE n.thread_id=$1 AND ($2::bigint IS NULL OR n.id<$2) ORDER BY n.id DESC LIMIT 50`,[thread.id,before])).rows;
  }));
  router.post(root + '/notes', route(async req => {
    staffOnly(req);
    const body = req.body?.body;
    if (typeof body !== 'string' || !body.trim() || body.length>2000) throw fail(400,'Write a note of up to 2,000 characters.');
    if (!(await consume(db,'team-note',req.user.sub,30,60000)).allowed) throw fail(429,'Please wait before adding more notes.');
    return transaction(db,async client => {
      const thread = await checkedThread(client,req,true);
      return (await client.query('INSERT INTO property_team_notes(thread_id,actor_id,body) VALUES($1,$2,$3) RETURNING id',
        [thread.id,req.user.sub,body.trim()])).rows[0];
    });
  }));
}
module.exports = { register, list, checkState, messagingManagers, hasManager, requireManager };

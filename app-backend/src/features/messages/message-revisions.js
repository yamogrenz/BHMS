const scopes = {
  chat: {
    table: 'chat_messages',
    parent: 'conversation_id',
    sender: 'sender_id',
    photo: ", photos='[]'::jsonb",
    limit: 5000,
    visible: `AND m.id>COALESCE((SELECT deleted_through_id FROM chat_inbox_state
      WHERE conversation_id=$1 AND user_id=$3),0)`,
  },
  support: {
    table: 'support_messages',
    parent: 'ticket_id',
    sender: 'sender_id',
    photo: ", photos='[]'::jsonb",
    limit: 4000,
    visible: 'AND m.to_status IS NULL AND (NOT m.internal OR $4::boolean)',
  },
  team: {
    table: 'property_team_messages',
    parent: 'thread_id',
    sender: 'actor_id',
    photo: '',
    limit: 4000,
    visible: '',
  },
};
const revisionFields = 'id,body,message_revision,edited_at,unsent_at';
const fail = (status, message) => Object.assign(new Error(message), { status });
const emojis = new Set(['👍', '❤️', '😂', '😮', '😢', '🙏']);
const validMessageId = (id) => /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id));

function changedMessages(scope) {
  const { table, parent } = scopes[scope];
  return `(m.message_revision>0 OR EXISTS (SELECT 1 FROM ${table} q
    WHERE q.${parent}=m.${parent} AND q.id=m.reply_to_id AND (q.edited_at IS NOT NULL OR q.unsent_at IS NOT NULL)))`;
}

async function messageContext(client, scope, messages, user, permissions = []) {
  if (!messages.length) return messages;
  const { table, parent } = scopes[scope];
  const visibility = scope === 'chat'
    ? `AND q.id>COALESCE((SELECT deleted_through_id FROM chat_inbox_state
       WHERE conversation_id=m.conversation_id AND user_id=$2),0)`
    : scope === 'support' ? 'AND (NOT q.internal OR m.internal)' : '';
  const { rows } = await client.query(`
    SELECT m.id, m.body, m.message_revision, m.edited_at, m.unsent_at,
      ${scope === 'support' ? '' : 'm.record_context,'}
      m.message_reactions->>($2::bigint)::text AS my_reaction,
      COALESCE((SELECT json_agg(json_build_object('emoji', r.emoji, 'count', r.total) ORDER BY r.emoji)
        FROM (SELECT value AS emoji, COUNT(*) AS total FROM jsonb_each_text(m.message_reactions) GROUP BY value) r
      ), '[]'::json) AS reactions,
      CASE WHEN m.unsent_at IS NOT NULL OR m.reply_to_id IS NULL THEN NULL ELSE json_build_object(
        'id', m.reply_to_id, 'body', LEFT(q.body, 160), 'revision', q.message_revision
      ) END AS reply
    FROM ${table} m LEFT JOIN ${table} q ON q.id=m.reply_to_id AND q.${parent}=m.${parent} ${visibility}
    WHERE m.id=ANY($1::bigint[])`, [messages.map(m => m.id), user.sub]);
  const details = new Map(rows.map(row => [String(row.id), row]));
  return messages.map(({ message_reactions, reply_to_id, ...message }) => {
    const context = details.get(String(message.id));
    if (context && (!context.record_context || context.unsent_at ||
        (scope === 'team' && user.role !== 'tenant' && !permissions.includes(context.record_context.kind + 's'))))
      delete context.record_context;
    return { ...message, ...context, ...(context?.unsent_at && 'photos' in message ? { photos: [], video: null } : {}) };
  });
}

async function replyTarget(client, scope, parentId, id, user, internal = false) {
  if (id == null) return null;
  if (!validMessageId(id)) throw fail(400, 'Choose a valid message to reply to.');
  const { table, parent, visible } = scopes[scope];
  const args = [parentId, id];
  if (scope === 'chat') args.push(user.sub);
  if (scope === 'support') args.push(internal && user.role === 'admin');
  const visibility = scope === 'support' ? visible.replace('$4', '$3') : visible;
  const row = await client.query(`SELECT id FROM ${table} m
    WHERE m.${parent}=$1 AND m.id=$2 AND m.unsent_at IS NULL ${visibility} FOR SHARE`, args);
  if (!row.rowCount) throw fail(404, 'This message is unavailable to reply to.');
  return Number(id);
}

async function revise(client, scope, parentId, messageId, user, action, input) {
  if (!validMessageId(messageId))
    throw fail(400, 'Choose a valid message.');
  const { table, parent, sender, photo, limit, visible } = scopes[scope];
  const editing = action === 'edit';
  const reacting = action === 'react';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  const revision = input?.revision;
  if (editing && (!body || body.length > limit || !Number.isInteger(revision) || revision < 0 || revision > 2147483647))
    throw fail(400, 'Enter a message of 1–' + limit.toLocaleString('en-US') + ' characters and its current revision.');
  if (reacting && input?.emoji !== null && !emojis.has(input?.emoji))
    throw fail(400, 'Choose one of the available reactions.');

  const args = [parentId, messageId, user.sub];
  if (scope === 'support') args.push(user.role === 'admin');
  const where = `m.${parent}=$1 AND m.id=$2 ${reacting ? '' : 'AND m.' + sender + '=$3'} ${visible}`;
  const update = editing
    ? `body=$${args.length + 1}, edited_at=NOW()`
    : reacting
      ? `message_reactions=CASE WHEN $${args.length + 1}::text IS NULL THEN m.message_reactions-($3::bigint)::text
          ELSE jsonb_set(m.message_reactions, ARRAY[($3::bigint)::text], to_jsonb($${args.length + 1}::text)) END`
      : `body='Message unsent', unsent_at=NOW(), message_reactions='{}'::jsonb${photo}${scope === 'support' ? '' : ', record_context=NULL'}`;
  const expected = editing ? `AND m.message_revision=$${args.length + 2}` : '';
  const result = await client.query(`
    UPDATE ${table} m SET ${update}, message_revision=m.message_revision+1
    WHERE ${where} AND m.unsent_at IS NULL ${expected}
    RETURNING ${revisionFields}`, editing ? [...args, body, revision] : reacting ? [...args, input.emoji] : args);
  if (result.rowCount) return (await messageContext(client, scope, result.rows, user))[0];

  const fallback = reacting ? 'AND $3::bigint IS NOT NULL' : '';
  const row = (await client.query(`SELECT ${revisionFields} FROM ${table} m WHERE ${where} ${fallback}`, args)).rows[0];
  if (!row) throw fail(404, 'Message not found.');
  if (action === 'unsend' && row.unsent_at) return (await messageContext(client, scope, [row], user))[0];
  if (row.unsent_at) throw fail(409, 'This message has already been unsent.');
  throw fail(409, 'This message changed. Reopen the editor to use the latest version.');
}

module.exports = { revise, revisionFields, messageContext, replyTarget, changedMessages };

const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const pool = require('../../src/config/database');
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'support-test-secret';
let client, server, url, photo;
before(async () => {
  client = await pool.connect();
  await client.query('SET search_path=pg_temp,public');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,email TEXT,role TEXT,is_active BOOLEAN DEFAULT TRUE,profile_image TEXT,public_id UUID NOT NULL DEFAULT gen_random_uuid(),onboarding_profile JSONB);
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT,name TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT,room_number TEXT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,booking_reference TEXT);
    CREATE TEMP TABLE payments(id BIGINT PRIMARY KEY,booking_id BIGINT);
    CREATE TEMP TABLE leases(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT);
    CREATE TEMP TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,read_at TIMESTAMPTZ,UNIQUE(recipient_id,event_key));
    INSERT INTO users(id,full_name,role) VALUES(1,'Tenant','tenant'),(2,'Other tenant','tenant'),(3,'Owner','owner'),(4,'Admin','admin'),(5,'Other admin','admin'),(6,'Guest','guest');
    UPDATE users SET email='person'||id||'@example.test';
    INSERT INTO users(id,full_name,email,role,is_active) VALUES(7,'Inactive tenant','inactive@example.test','tenant',FALSE);
    INSERT INTO users(id,full_name,email,role,onboarding_profile) VALUES(8,'Property Manager','manager@example.test','owner','{"applicantType":"manager"}');
    INSERT INTO boarding_houses VALUES(1,3,'Garden House'); INSERT INTO rooms VALUES(1,1,'Room 101');
    INSERT INTO bookings VALUES(1,1,1,'BK-TEST'); INSERT INTO payments VALUES(1,1); INSERT INTO leases VALUES(1,1,1);`);
  const sql = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/20261106-customer-support.sql'),
      'utf8',
    )
    .replaceAll('CREATE TABLE IF NOT EXISTS support_', 'CREATE TEMP TABLE IF NOT EXISTS support_');
  await client.query(sql);
  await client.query(sql);
  await client.query(`ALTER TABLE support_tickets ADD COLUMN public_reference TEXT NOT NULL DEFAULT ('SUP-' || upper(substring(replace(gen_random_uuid()::text,'-',''),1,24)));
    ALTER TABLE payments ADD COLUMN public_reference TEXT NOT NULL DEFAULT ('PAY-' || upper(substring(replace(gen_random_uuid()::text,'-',''),1,24)));
    ALTER TABLE leases ADD COLUMN public_reference TEXT NOT NULL DEFAULT ('LSE-' || upper(substring(replace(gen_random_uuid()::text,'-',''),1,24)));`);
  const inboxMigration=fs.readFileSync(path.join(__dirname,'../../database/migrations/20261112-support-inbox-actions.sql'),'utf8');
  await client.query(inboxMigration);await client.query(inboxMigration);
  await require('../helpers/message-revision-table')(client, 'support_messages');
  await require('../helpers/video-table')(client);
  const helper = require.resolve('../../src/shared/http-helpers');
  require.cache[helper] = {
    id: helper,
    filename: helper,
    loaded: true,
    exports: {
      db: {
        query: (...args) => client.query(...args),
        connect: async () => ({ query: (...args) => client.query(...args), release() {} }),
      },
    },
  };
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/support', require('../../src/features/support/support.routes'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ message: err.message }));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  url = `http://127.0.0.1:${server.address().port}/support`;
  photo =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 2, height: 2, channels: 3, background: 'green' } })
        .png()
        .toBuffer()
    ).toString('base64');
});
beforeEach(async () => {
  await client.query(
    'TRUNCATE message_video_uploads,support_reads,support_messages,support_tickets,account_notifications RESTART IDENTITY',
  );
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  client?.release();
  await pool.end();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
const roles = { 1: 'tenant', 2: 'tenant', 3: 'owner', 4: 'admin', 5: 'admin', 6: 'guest', 8: 'owner' };
const request = (suffix = '', method = 'GET', body, user = 1, role = roles[user]) =>
  fetch(url + suffix, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ sub: user, role }, process.env.JWT_SECRET),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
const uid = () => require('node:crypto').randomUUID();
const draft = (extras) => ({
  clientRequestId: uid(),
  subject: 'Cannot find my payment',
  category: 'payments',
  message: 'I need help finding the receipt I submitted yesterday.',
  ...extras,
});
const create = (extras, user = 1) => request('', 'POST', draft(extras), user);

test('only admins can search active support recipients by name or email', async () => {
  for(const user of [1,3,6])assert.equal((await request('/recipients?q=tenant','GET',undefined,user)).status,403);
  assert.deepEqual(await (await request('/recipients?q=t','GET',undefined,4)).json(),[]);
  const people=await (await request('/recipients?q=TENANT','GET',undefined,4)).json();
  assert.deepEqual(people.map(person=>Number(person.id)).sort(),[1,2]);
  assert(people.every(person=>Object.keys(person).sort().join(',')==='account_type,email,full_name,id,public_id,role'));
  assert.equal(Number((await (await request('/recipients?q=PERSON3@EXAMPLE.TEST','GET',undefined,4)).json())[0].id),3);
  assert.deepEqual(await (await request('/recipients?q=%25%25','GET',undefined,4)).json(),[]);
});
test('the support inbox and recipient search display the manager account type', async () => {
  await client.query(`INSERT INTO support_tickets(requester_id,client_request_id,subject,category)
    VALUES (1,$1,'Existing tenant request','account'), (3,$2,'Existing owner request','account')`, [uid(), uid()]);
  assert.equal((await create({}, 8)).status, 201);

  const response = await request('', 'GET', undefined, 4);
  assert.equal(response.status, 200);
  const inbox = await response.json();
  assert.deepEqual(Object.fromEntries(inbox.map(row => [row.requester_id, row.requester_role])), {
    1: 'tenant', 3: 'owner', 8: 'manager',
  });
  const manager = inbox.find(row => Number(row.requester_id) === 8);
  assert.equal((await request('/' + manager.id + '/inbox', 'PATCH', { archived: true, confirmAction: true }, 4)).status, 200);
  const archived = (await (await request('', 'GET', undefined, 4)).json()).find(row => row.id === manager.id);
  assert.equal(archived.is_archived, true);
  assert.equal(archived.requester_role, 'manager');

  const [recipient] = await (await request('/recipients?q=manager', 'GET', undefined, 4)).json();
  assert.equal(recipient.role, 'owner');
  assert.equal(recipient.account_type, 'manager');
});
test('an admin can contact a tenant or owner privately and the user sees an unread support conversation', async () => {
  for(const recipientId of [1,3]) {
    const response=await request('/contact-user','POST',draft({recipientId,photos:[photo]}),4);
    assert.equal(response.status,201);const created=await response.json();
    const detail=await (await request('/'+created.id,'GET',undefined,recipientId)).json();
    assert.equal(Number(detail.requester_id),recipientId);assert.equal(detail.initiated_by_support,true);
    assert.equal(detail.messages.length,1);assert.equal(detail.messages[0].sender_role,'admin');assert.equal(Number(detail.messages[0].sender_id),4);assert.equal(detail.messages[0].internal,false);
    assert.equal(detail.messages[0].photos.length,1);
    const list=await (await request('','GET',undefined,recipientId)).json();
    assert.equal(list.length,1);assert.equal(Number(list[0].unread_count),1);assert.equal(list[0].initiated_by_support,true);
    assert.equal((await request('/'+created.id,'GET',undefined,2)).status,404);
    assert.equal((await request('/'+created.id+'/messages','POST',{clientRequestId:uid(),message:'Unrelated user reply'},2)).status,404);
    const notifications=(await client.query('SELECT recipient_id,target FROM account_notifications WHERE record_id=$1',[created.id])).rows;
    assert.equal(notifications.length,1);assert.equal(Number(notifications[0].recipient_id),recipientId);assert.equal(notifications[0].target.type,'support');
  }
  assert.deepEqual(await (await request('','GET',undefined,2)).json(),[]);
});
test('admin contact validates recipients and rejects spoofing, internal messages and foreign links without leaving tickets', async () => {
  for(const user of [1,3,6])assert.equal((await request('/contact-user','POST',draft({recipientId:2}),user)).status,403);
  assert.equal((await create({recipientId:2})).status,403);
  for(const recipientId of [4,6,7,999,0])assert.equal((await request('/contact-user','POST',draft({recipientId}),4)).status,400);
  for(const extra of [{},{recipientId:1,internal:true},{recipientId:1,relatedType:'booking',relatedId:1},{recipientId:1,message:'short'},{recipientId:1,videoId:uid()}]){
    assert.equal((await request('/contact-user','POST',draft(extra),4)).status,400);
  }
  assert.equal(Number((await client.query('SELECT count(*) FROM support_tickets')).rows[0].count),0);
});
test('admin contact retries are idempotent and cannot be reused for another recipient or administrator', async () => {
  const body=draft({recipientId:1});
  const first=await request('/contact-user','POST',body,4);assert.equal(first.status,201);const saved=await first.json();
  const retry=await request('/contact-user','POST',body,4);assert.equal(retry.status,200);assert.equal((await retry.json()).id,saved.id);
  assert.equal((await request('/contact-user','POST',{...body,recipientId:3},4)).status,409);
  assert.equal((await request('/contact-user','POST',body,5)).status,409);
  for(const table of ['support_tickets','support_messages','account_notifications'])assert.equal(Number((await client.query('SELECT count(*) FROM '+table)).rows[0].count),1);
});
test('a user can reply to an admin-started thread and private admin notes stay hidden', async () => {
  const response=await request('/contact-user','POST',draft({recipientId:1}),4);assert.equal(response.status,201);const saved=await response.json();
  assert.equal((await request('/'+saved.id+'/read','POST',{lastMessageId:1},1)).status,200);
  assert.equal(Number((await (await request('','GET',undefined,1)).json())[0].unread_count),0);
  assert.equal((await request('/'+saved.id+'/inbox','PATCH',{archived:true,confirmAction:true},4)).status,200);
  assert.equal((await request('/'+saved.id+'/messages','POST',{clientRequestId:uid(),message:'Thank you, I will upload my permit.'},1)).status,200);
  assert.equal((await request('/'+saved.id+'/messages','POST',{clientRequestId:uid(),message:'An internal note for administrators.',internal:true},4)).status,200);
  const visible=await (await request('/'+saved.id,'GET',undefined,1)).json();assert.equal(visible.messages.length,2);assert(visible.messages.every(message=>!message.internal));
  const inbox=await (await request('','GET',undefined,4)).json();assert.equal(inbox[0].is_archived,false);assert.equal(Number(inbox[0].unread_count),1);
  assert.deepEqual((await client.query("SELECT recipient_id FROM account_notifications WHERE recipient_id IN (4,5) ORDER BY recipient_id")).rows.map(row=>Number(row.recipient_id)),[4,5]);
});
test('support inbox actions require admin permission and explicit confirmation',async()=>{
  await create();
  for(const user of [1,2,3])for(const method of ['PATCH','DELETE'])assert.equal((await request('/1/inbox',method,{archived:true,confirmAction:true,confirmDeletion:true},user)).status,403);
  assert.equal((await request('/1/inbox','PATCH',{archived:true},4)).status,400);
  assert.equal((await request('/1/inbox','DELETE',{},4)).status,400);
  assert.equal((await request('/999/inbox','DELETE',{confirmDeletion:true},4)).status,404);
  assert.equal((await request('', 'GET',undefined,4)).status,200);
});
test('support senders can change their own replies and private notes without changing ticket history', async () => {
  assert.equal((await create()).status, 201);
  const reply = await request('/1/messages', 'POST', { clientRequestId: uid(), message: 'Support reply', photos: [photo] }, 4);
  assert.equal(reply.status, 200);
  const path = '/1/messages/' + (await reply.json()).id;
  assert.equal((await request(path, 'PATCH', { body: 'Other admin edit', revision: 0 }, 5)).status, 404);
  const edited = await request(path, 'PATCH', { body: 'Corrected support reply', revision: 0 }, 4);
  assert.equal(edited.status, 200);
  const ticket = await (await request('/1')).json();
  assert.equal(ticket.messages.at(-1).body, 'Corrected support reply');
  assert.equal(ticket.messages.at(-1).photos.length, 1);
  assert.equal((await request(path, 'DELETE', undefined, 1)).status, 404);
  assert.equal((await request(path, 'DELETE', undefined, 4)).status, 200);
  const unsent = (await (await request('/1')).json()).messages.at(-1);
  assert.equal(unsent.body, 'Message unsent');
  assert.deepEqual(unsent.photos, []);
  assert.equal(unsent.video, null);
  const note = await (await request('/1/messages', 'POST', { clientRequestId: uid(), message: 'Private note', internal: true }, 4)).json();
  assert.equal((await request('/1/messages/' + note.id, 'PATCH', { body: 'Edited private note', revision: 0 }, 4)).status, 200);
  assert.equal((await request('/1/messages/' + note.id + '/reaction', 'PUT', { emoji: '👍' }, 1)).status, 404);
  assert.equal((await request('/1/messages', 'POST', { clientRequestId: uid(), message: 'Public reply to private content', replyToId: note.id }, 4)).status, 404);
  assert.equal((await request('/1/messages', 'POST', { clientRequestId: uid(), message: 'Private reply', replyToId: note.id, internal: true }, 4)).status, 200);
  assert.equal((await (await request('/1')).json()).messages.some(message => message.internal), false);
  const current = await (await request('/1', 'GET', undefined, 4)).json();
  assert.equal((await request('/1/status', 'PATCH', { clientRequestId: uid(), status: 'resolved', expectedVersion: current.version }, 4)).status, 200);
  const event = (await (await request('/1', 'GET', undefined, 4)).json()).messages.at(-1);
  assert.equal(event.to_status, 'resolved');
  assert.equal((await request('/1/messages/' + event.id, 'DELETE', undefined, 4)).status, 404);
});
test('archive, restore and delete affect only one admin inbox and preserve requester history',async()=>{
  await create();
  assert.equal((await request('/1/inbox','PATCH',{archived:true,confirmAction:true},4)).status,200);
  assert.equal((await (await request('','GET',undefined,4)).json())[0].is_archived,true);
  assert.equal((await (await request('','GET',undefined,5)).json())[0].is_archived,false);
  assert.equal((await request('/1/inbox','PATCH',{archived:false,confirmAction:true},4)).status,200);
  assert.equal((await (await request('','GET',undefined,4)).json())[0].is_archived,false);
  assert.equal((await request('/1/inbox','DELETE',{confirmDeletion:true},4)).status,200);
  assert.equal((await (await request('','GET',undefined,4)).json()).length,0);
  assert.equal((await (await request('','GET',undefined,5)).json()).length,1);
  assert.equal((await (await request('/1','GET',undefined,1)).json()).messages.length,1);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM support_tickets')).rows[0].count,1);
});
test('a new public reply restores hidden support conversations; private notes do not',async()=>{
  await create();await request('/1/inbox','DELETE',{confirmDeletion:true},4);
  await request('/1/messages','POST',{clientRequestId:uid(),message:'Private investigation note',internal:true},5);
  assert.equal((await (await request('','GET',undefined,4)).json()).length,0);
  await request('/1/messages','POST',{clientRequestId:uid(),message:'More details for my concern'},1);
  assert.equal((await (await request('','GET',undefined,4)).json()).length,1);
});
const reply = (extras, user = 4) =>
  request(
    '/1/messages',
    'POST',
    { clientRequestId: uid(), message: 'We are reviewing your request.', ...extras },
    user,
  );
const status = (value, version, user = 4, extras) =>
  request(
    '/1/status',
    'PATCH',
    { status: value, expectedVersion: version, clientRequestId: uid(), ...extras },
    user,
  );

test('creates a private request with a reference and notifies all active admins, not the sender', async () => {
  const r = await create({ photos: [photo] });
  assert.equal(r.status, 201);
  const created = await r.json();
  assert.match(created.reference, /^SUP-[A-F0-9]{24}$/);
  const detail = await (await request('/1')).json();
  assert.equal(detail.reference, created.reference);
  assert.equal((await (await request('')).json())[0].reference, created.reference);
  assert.match(detail.messages[0].photos[0], /^data:image\/webp;base64,/);
  assert.deepEqual(
    (
      await client.query('SELECT recipient_id FROM account_notifications ORDER BY recipient_id')
    ).rows.map((r) => Number(r.recipient_id)),
    [4, 5],
  );
});
test('owners can submit and read their own support requests', async () => {
  assert.equal((await create(undefined, 3)).status, 201);
  assert.equal((await request('/1', 'GET', undefined, 3)).status, 200);
  assert.equal((await request('/1')).status, 404);
});
test('requesters cannot read another ticket, its screenshots, replies, status or read endpoint', async () => {
  await create({ photos: [photo] });
  for (const user of [2, 3]) {
    assert.equal((await request('/1', 'GET', undefined, user)).status, 404);
    assert.equal((await reply({}, user)).status, 404);
    assert.equal((await status('open', 1, user)).status, 404);
    assert.equal((await request('/1/read', 'POST', { lastMessageId: 1 }, user)).status, 404);
    assert.deepEqual(await (await request('', 'GET', undefined, user)).json(), []);
  }
});
test('only active, correctly authenticated tenant/owner/admin accounts can use support', async () => {
  assert.equal((await request('', 'GET', undefined, 6)).status, 403);
  assert.equal((await request('', 'GET', undefined, 1, 'admin')).status, 403);
  assert.equal((await create(undefined, 4)).status, 403);
  assert.equal((await fetch(url)).status, 401);
});
test('rejects invalid fields and files without creating partial tickets', async () => {
  for (const payload of [
    { subject: '' },
    { category: 'made-up' },
    { photos: ['data:image/png;base64,bm90LXBob3Rv'] },
    { internal: true },
  ])
    assert.equal((await create(payload)).status, 400);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM support_tickets')).rows[0].count),
    0,
  );
});
test('related record choices are scoped and submitted references are checked server-side', async () => {
  assert.equal((await (await request('/related-records')).json()).length, 3);
  assert.equal((await (await request('/related-records', 'GET', undefined, 3)).json()).length, 4);
  assert.equal((await create({ relatedType: 'property', relatedId: 1 })).status, 400);
  assert.equal((await create({ relatedType: 'booking', relatedId: 1 })).status, 201);
  assert.match((await (await request('/1')).json()).related_label, /BK-TEST/);
});
test('submission retries do not duplicate the ticket, message or notifications', async () => {
  const body = draft();
  assert.equal((await request('', 'POST', body)).status, 201);
  assert.equal((await request('', 'POST', body)).status, 200);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM support_tickets')).rows[0].count),
    1,
  );
  assert.equal(
    Number((await client.query('SELECT count(*) FROM support_messages')).rows[0].count),
    1,
  );
  assert.equal(
    Number((await client.query('SELECT count(*) FROM account_notifications')).rows[0].count),
    2,
  );
});
test('admin replies notify the requester, while requester replies notify admins', async () => {
  await create();
  assert.equal((await reply()).status, 200);
  assert.equal((await reply({ message: 'Thank you for checking this issue.' }, 1)).status, 200);
  const n = (
    await client.query('SELECT recipient_id,target FROM account_notifications ORDER BY id')
  ).rows;
  assert.deepEqual(n.map((r) => Number(r.recipient_id)).sort(), [1, 4, 4, 5, 5]);
  assert(n.every((r) => r.target.type === 'support' && Number.isSafeInteger(r.target.eventId)));
});
test('private admin notes never appear in requester details, list preview, counts or notifications', async () => {
  await create();
  assert.equal(
    (await reply({ internal: true, message: 'PRIVATE INTERNAL NOTE', photos: [photo] })).status,
    200,
  );
  assert.equal((await (await request('/1')).json()).messages.length, 1);
  assert.equal((await (await request('/1', 'GET', undefined, 4)).json()).messages.length, 2);
  const list = await (await request()).json();
  assert(!JSON.stringify(list).includes('PRIVATE'));
  assert.equal(Number(list[0].unread_count), 0);
  assert.equal(
    Number((await client.query('SELECT count(*) FROM account_notifications')).rows[0].count),
    2,
  );
  assert.equal((await reply({ internal: true }, 1)).status, 403);
});
test('status changes use optimistic locking, preserve history and allow requester reopening', async () => {
  await create();
  assert.equal((await status('resolved', 1, 1)).status, 403);
  assert.equal((await status('in_progress', 1)).status, 200);
  assert.equal((await status('resolved', 1)).status, 409);
  assert.equal((await status('resolved', 2)).status, 200);
  assert.equal((await reply()).status, 409);
  assert.equal((await status('open', 3, 1)).status, 200);
  assert.equal((await reply({}, 1)).status, 200);
  assert.equal((await (await request('/1')).json()).messages.length, 5);
});
test('reply and status retries are idempotent', async () => {
  await create();
  const key = uid();
  assert.equal((await reply({ clientRequestId: key })).status, 200);
  assert.equal((await reply({ clientRequestId: key })).status, 200);
  const statusKey = uid();
  assert.equal((await status('resolved', 2, 4, { clientRequestId: statusKey })).status, 200);
  assert.equal((await status('resolved', 2, 4, { clientRequestId: statusKey })).status, 200);
  assert.equal((await (await request('/1')).json()).messages.length, 3);
});
test('read acknowledgement only marks displayed messages and keeps newer replies unread', async () => {
  await create();
  await reply();
  await reply({ message: 'A second update just arrived.' });
  assert.equal((await request('/1/read', 'POST', { lastMessageId: 2 })).status, 200);
  assert.equal(Number((await (await request()).json())[0].unread_count), 1);
  assert.equal(
    Number(
      (
        await client.query(
          'SELECT count(*) FROM account_notifications WHERE recipient_id=1 AND read_at IS NULL',
        )
      ).rows[0].count,
    ),
    1,
  );
  assert.equal((await request('/1/read', 'POST', { lastMessageId: 999 })).status, 404);
  assert.equal((await request('/1/read', 'POST', { lastMessageId: 3 })).status, 200);
  assert.equal(Number((await (await request()).json())[0].unread_count), 0);
});

const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
let client;
let server;
let url;
let conversationId;
let firstMessage;

// Every fixture lives in connection-local temporary tables. No application records are changed.
before(async () => {
  client = await pool.connect();
  await client.query(`
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY, full_name TEXT, role TEXT, onboarding_profile JSONB, is_active BOOLEAN DEFAULT TRUE, profile_image TEXT,owner_verification_status TEXT DEFAULT 'approved',public_id UUID NOT NULL DEFAULT gen_random_uuid());
    CREATE TEMP TABLE boarding_houses(id BIGINT PRIMARY KEY, owner_id BIGINT, status TEXT);
    CREATE TEMP TABLE rooms(id BIGINT PRIMARY KEY, boarding_house_id BIGINT);
    CREATE TEMP TABLE bookings(id BIGINT PRIMARY KEY, room_id BIGINT, tenant_id BIGINT);
    CREATE TEMP TABLE visit_requests(id BIGINT PRIMARY KEY, room_id BIGINT, tenant_id BIGINT);
    INSERT INTO users(id,full_name,role,is_active) VALUES
      (1,'Tenant One','tenant',TRUE),(2,'Owner One','owner',TRUE),(3,'Tenant Two','tenant',TRUE),
      (4,'Owner Two','owner',TRUE),(5,'Admin','admin',TRUE),(6,'Inactive Owner','owner',FALSE),(7,'Unrelated Tenant','tenant',TRUE);
    INSERT INTO boarding_houses VALUES(1,2,'approved'),(2,4,'approved'),(3,6,'approved');
    INSERT INTO rooms VALUES(1,1),(2,2);
    INSERT INTO bookings VALUES(1,1,1);
    INSERT INTO visit_requests VALUES(1,1,3);
  `);
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/messaging.sql'), 'utf8');
  await client.query(migration.replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE'));
  await client.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261110-message-photos.sql'), 'utf8'));
  await require('../helpers/message-revision-table')(client, 'chat_messages');
  await require('../helpers/video-table')(client);
  require.cache[require.resolve('../../src/shared/http-helpers')] = {
    id: require.resolve('../../src/shared/http-helpers'), filename: require.resolve('../../src/shared/http-helpers'), loaded: true,
    exports: { db: { query: (...args) => client.query(...args), connect: async () => ({ query: (...args) => client.query(...args), release() {} }) } },
  };
  const app = express();
  app.use(express.json());
  app.use('/messages', require('../../src/features/messages/messages.routes.js'));
  server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${server.address().port}/messages`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (client) client.release();
  await pool.end();
});
async function request(id, role, route, method = 'GET', body) {
  ({route,body}=await require('../helpers/public-user-fixture').requestReferences(client,route,body));
  const headers = { 'Content-Type': 'application/json' };
  if (id) headers.Authorization = `Bearer ${jwt.sign({ sub: id, role }, process.env.JWT_SECRET)}`;
  return fetch(url + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function json(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

test('authentication, role restrictions, and disabled accounts are enforced', async () => {
  assert.equal((await request(null, null, '/conversations')).status, 401);
  assert.equal((await request(5, 'admin', '/conversations')).status, 403);
  assert.equal((await request(6, 'owner', '/conversations')).status, 403);
});
test('contact lists contain only eligible active tenants and owners', async () => {
  const ownerContacts = await json(await request(2, 'owner', '/contacts'));
  assert.deepEqual(ownerContacts.map((contact) => Number(contact.id)).sort(), [1, 3,4,7]);
  const tenantContacts = await json(await request(1, 'tenant', '/contacts'));
  assert.deepEqual(tenantContacts.map((contact) => Number(contact.id)).sort(), [2,3,4,7]);
});
test('reopening the same tenant-owner pair creates only one conversation', async () => {
  const chat = await json(await request(1, 'tenant', '/conversations', 'POST', { contactId: 2 }));
  conversationId = Number(chat.id);
  const reopened = await json(await request(2, 'owner', '/conversations', 'POST', { contactId: 1 }));
  assert.equal(Number(reopened.id), conversationId);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM chat_conversations')).rows[0].count, 1);
});
test('messages are stored with the authenticated sender and retries do not duplicate them', async () => {
  const payload = { body: 'Hello! Can I arrange a viewing?', clientMessageId: randomUUID(), senderId: 2 };
  firstMessage = await json(await request(1, 'tenant', `/conversations/${conversationId}/messages`, 'POST', payload), 201);
  assert.equal(Number(firstMessage.sender_id), 1);
  const retry = await json(await request(1, 'tenant', `/conversations/${conversationId}/messages`, 'POST', payload), 201);
  assert.equal(retry.id, firstMessage.id);
  assert.equal((await request(1, 'tenant', `/conversations/${conversationId}/messages`, 'POST', { ...payload, body: 'Different message using the same key' })).status, 409);
  const messages = await json(await request(2, 'owner', `/conversations/${conversationId}/messages`));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].body, payload.body);
});
test('unread counts and seen receipts advance only for the participant who reads', async () => {
  const inbox = await json(await request(2, 'owner', '/conversations'));
  assert.equal(inbox[0].unread_count, 1);
  assert.equal((await request(2, 'owner', `/conversations/${conversationId}/read`, 'POST', { lastMessageId: Number(firstMessage.id) })).status, 204);
  assert.equal((await json(await request(2, 'owner', '/conversations')))[0].unread_count, 0);
  assert.equal(Number((await json(await request(1, 'tenant', '/conversations')))[0].recipient_last_read_id), Number(firstMessage.id));
});
test('another tenant cannot list, read, send, or mark messages in a private conversation', async () => {
  assert.equal((await json(await request(3, 'tenant', '/conversations'))).length, 0);
  assert.equal((await request(3, 'tenant', `/conversations/${conversationId}/messages`)).status, 404);
  assert.equal((await request(3, 'tenant', `/conversations/${conversationId}/messages`, 'POST', { body: 'Unauthorized', clientMessageId: randomUUID() })).status, 404);
  assert.equal((await request(3, 'tenant', `/conversations/${conversationId}/read`, 'POST', { lastMessageId: Number(firstMessage.id) })).status, 404);
});
test('owners can reply and invalid message content is rejected', async () => {
  const reply = await json(await request(2, 'owner', `/conversations/${conversationId}/messages`, 'POST', { body: 'Yes, what time works for you?', clientMessageId: randomUUID() }), 201);
  assert.equal(Number(reply.sender_id), 2);
  for (const body of ['', '   ', 'a'.repeat(5001)]) {
    assert.equal((await request(1, 'tenant', `/conversations/${conversationId}/messages`, 'POST', { body, clientMessageId: randomUUID() })).status, 400);
  }
});
test('read markers cannot use a message from another conversation', async () => {
  const other = await json(await request(1, 'tenant', '/conversations', 'POST', { contactId: 4 }));
  const message = await json(await request(1, 'tenant', `/conversations/${other.id}/messages`, 'POST', { body: 'A separate conversation', clientMessageId: randomUUID() }), 201);
  assert.equal((await request(2, 'owner', `/conversations/${conversationId}/read`, 'POST', { lastMessageId: Number(message.id) })).status, 400);
});
test('older-history and incremental polling cursors preserve message order without losing history', async () => {
  for (let i = 0; i < 65; i++) await client.query('INSERT INTO chat_messages(conversation_id,sender_id,body,client_message_id) VALUES($1,1,$2,$3)', [conversationId, `History message ${i}`, randomUUID()]);
  const recent = await json(await request(1, 'tenant', `/conversations/${conversationId}/messages`));
  assert.equal(recent.length, 50);
  const earlier = await json(await request(1, 'tenant', `/conversations/${conversationId}/messages?before=${recent[0].id}`));
  const all = [...earlier, ...recent].map((message) => Number(message.id));
  assert.equal(all.length, 67);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all, [...all].sort((a, b) => a - b));
  const later = await json(await request(1, 'tenant', `/conversations/${conversationId}/messages?after=${recent[0].id}`));
  assert.deepEqual(later.map((message) => message.id), recent.slice(1).map((message) => message.id));
});

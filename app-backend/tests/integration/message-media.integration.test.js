const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const { promisify } = require('node:util'),
  { execFile } = require('node:child_process'),
  { randomUUID } = require('node:crypto');
const express = require('express'),
  jwt = require('jsonwebtoken'),
  sharp = require('sharp');
const pool = require('../../src/config/database');
let client, server, url, tmp, shortVideo, longVideo, conversation;
const roles = { 1: 'tenant', 2: 'owner', 3: 'tenant', 4: 'admin' };
const originalSecret = process.env.JWT_SECRET;
before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kalirent-message-video-'));
  for (const [name, seconds] of [
    ['short', 1],
    ['long', 31],
  ])
    await promisify(execFile)(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=teal:s=64x64:r=10',
        '-t',
        String(seconds),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-an',
        path.join(tmp, name + '.mp4'),
      ],
      { windowsHide: true, timeout: 20000 },
    );
  shortVideo = await fs.readFile(path.join(tmp, 'short.mp4'));
  longVideo = await fs.readFile(path.join(tmp, 'long.mp4'));
  client = await pool.connect();
  await client.query('SET search_path=pg_temp,public');
  await client.query(`CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,role TEXT,onboarding_profile JSONB,is_active BOOLEAN DEFAULT TRUE,profile_image TEXT,owner_verification_status TEXT DEFAULT 'approved',public_id UUID DEFAULT gen_random_uuid());
 INSERT INTO users(id,full_name,role) VALUES(1,'Tenant','tenant'),(2,'Owner','owner'),(3,'Stranger','tenant'),(4,'Admin','admin');
 CREATE TEMP TABLE account_notifications(id BIGSERIAL PRIMARY KEY,recipient_id BIGINT,event_key TEXT,kind TEXT,record_id BIGINT,message TEXT,target JSONB,UNIQUE(recipient_id,event_key));`);
  for (const name of [
    'messaging.sql',
    '20261105-conversation-inbox-state.sql',
    '20261110-message-photos.sql',
    '20261106-customer-support.sql',
    '20261112-support-inbox-actions.sql',
  ]) {
    const sql = (
      await fs.readFile(path.join(__dirname, '../../database/migrations', name), 'utf8')
    ).replaceAll('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS');
    await client.query(sql);
  }
  await require('../helpers/message-revision-table')(client, 'chat_messages', 'support_messages');
  await require('../helpers/video-table')(client);
  const helper = require.resolve('../../src/shared/http-helpers'),
    query = (...args) => client.query(...args);
  require.cache[helper] = {
    id: helper,
    filename: helper,
    loaded: true,
    exports: { db: { query, connect: async () => ({ query, release() {} }) } },
  };
  process.env.JWT_SECRET = 'private-message-video-test';
  const app = express();
  app.use(express.json({ limit: '42mb' }));
  app.use('/media', require('../../src/features/messages/message-media.routes'));
  app.use('/messages', require('../../src/features/messages/messages.routes'));
  app.use('/support', require('../../src/features/support/support.routes'));
  app.use((error, req, res, next) =>
    res.status(error.status || 500).json({ message: error.message }),
  );
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  url = 'http://127.0.0.1:' + server.address().port;
  const publicId = (await client.query('SELECT public_id FROM users WHERE id=2')).rows[0].public_id;
  const response = await request(1, '/messages/conversations', 'POST', { contactId: publicId });
  assert.equal(response.status, 200);
  conversation = (await response.json()).id;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (client) {
    const rows = (await client.query('SELECT storage_key FROM pg_temp.message_video_uploads')).rows;
    const { directory } = require('../../src/features/messages/message-videos');
    for (const row of rows) await fs.unlink(path.join(directory, row.storage_key)).catch(() => {});
    client.release();
  }
  if (tmp) await fs.rm(tmp, { recursive: true, force: true });
  await pool.end();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
function headers(user) {
  return user
    ? {
        Authorization:
          'Bearer ' + jwt.sign({ sub: user, role: roles[user] }, process.env.JWT_SECRET),
      }
    : {};
}
function request(user, route, method = 'GET', body) {
  return fetch(url + route, {
    method,
    headers: { ...headers(user), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function upload(user, bytes = shortVideo, type = 'video/mp4', scope = 'chat', count = 1) {
  const body = new FormData();
  for (let i = 0; i < count; i++) body.append('video', new Blob([bytes], { type }), 'visit.mp4');
  return fetch(url + '/media/' + scope, { method: 'POST', headers: headers(user), body });
}
test('video validation rejects unauthenticated, disguised, long, oversized and multiple files', async () => {
  assert.equal((await upload(null)).status, 401);
  assert.equal((await upload(1, Buffer.from('<svg/>'))).status, 400);
  const long = await upload(1, longVideo);
  assert.equal(long.status, 400);
  assert.match((await long.json()).message, /30 seconds/);
  const huge = await upload(1, Buffer.alloc(20 * 1024 * 1024 + 1));
  assert.equal(huge.status, 413);
  assert.match((await huge.json()).message, /20 MB/);
  assert.equal((await upload(1, shortVideo, 'video/mp4', 'chat', 2)).status, 400);
  assert.equal((await upload(1, shortVideo, 'image/png')).status, 400);
  assert.equal((await upload(4)).status, 400);
  assert.equal(
    (await client.query('SELECT count(*)::int AS n FROM message_video_uploads')).rows[0].n,
    0,
  );
});
test('one private video is attached per message, retries are safe and only visible participants can fetch it', async () => {
  const response = await upload(1);
  assert.equal(response.status, 201);
  const video = await response.json();
  assert(video.duration > 0 && video.duration <= 30);
  assert.equal(video.sizeBytes, shortVideo.length);
  assert.equal(video.storage_key, undefined);
  assert.equal((await request(3, '/media/' + video.id)).status, 404);
  assert.equal((await request(2, '/media/' + video.id)).status, 404);
  const payload = { body: '', clientMessageId: randomUUID(), videoId: video.id };
  assert.equal(
    (await request(3, `/messages/conversations/${conversation}/messages`, 'POST', payload)).status,
    404,
  );
  const sent = await request(
    1,
    `/messages/conversations/${conversation}/messages`,
    'POST',
    payload,
  );
  assert.equal(sent.status, 201);
  const message = await sent.json();
  assert.equal(message.video.id, video.id);
  const retry = await request(
    1,
    `/messages/conversations/${conversation}/messages`,
    'POST',
    payload,
  );
  assert.equal((await retry.json()).id, message.id);
  assert.equal(
    (
      await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
        ...payload,
        videoId: undefined,
        body: '',
      })
    ).status,
    400,
  );
  const changed = await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
    ...payload,
    videoId: randomUUID(),
  });
  assert.equal(changed.status, 409);
  assert.equal(
    (
      await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
        ...payload,
        clientMessageId: randomUUID(),
      })
    ).status,
    400,
  );
  const download = await request(2, '/media/' + video.id);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), shortVideo);
  assert.equal((await request(4, '/media/' + video.id)).status, 404);
  assert.equal(
    (await (await request(2, `/messages/conversations/${conversation}/messages`)).json())[0].video
      .id,
    video.id,
  );
  await request(2, `/messages/conversations/${conversation}`, 'DELETE', { confirmDeletion: true });
  assert.equal((await request(2, '/media/' + video.id)).status, 404);
  assert.equal((await request(1, '/media/' + video.id)).status, 200);
  const unsent = await request(1, `/messages/conversations/${conversation}/messages/${message.id}`, 'DELETE');
  assert.equal(unsent.status, 200);
  assert.equal((await request(1, '/media/' + video.id)).status, 404);
  const history = await (await request(1, `/messages/conversations/${conversation}/messages`)).json();
  assert.equal(history.find(item => item.id === message.id).video, null);
});
test('upload ownership, destination scope and removing unused videos are enforced', async () => {
  const video = await (await upload(3)).json();
  const payload = { body: 'Not my upload', clientMessageId: randomUUID(), videoId: video.id };
  assert.equal(
    (await request(1, `/messages/conversations/${conversation}/messages`, 'POST', payload)).status,
    400,
  );
  await request(1, '/media/' + video.id, 'DELETE');
  assert.equal((await request(3, '/media/' + video.id)).status, 200);
  await request(3, '/media/' + video.id, 'DELETE');
  assert.equal((await request(3, '/media/' + video.id)).status, 404);
  const support = await (await upload(1, shortVideo, 'video/mp4', 'support')).json();
  assert.equal(
    (
      await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
        ...payload,
        videoId: support.id,
      })
    ).status,
    400,
  );
});
test('Support videos respect requester access and private admin notes', async () => {
  const video = await (await upload(1, shortVideo, 'video/mp4', 'support')).json();
  const created = await request(1, '/support', 'POST', {
    subject: 'Video of a problem',
    category: 'technical',
    message: 'Please see this video attachment.',
    clientRequestId: randomUUID(),
    videoId: video.id,
  });
  assert.equal(created.status, 201);
  const ticket = await created.json();
  assert.equal((await request(4, '/media/' + video.id)).status, 200);
  assert.equal((await request(3, '/media/' + video.id)).status, 404);
  const privateVideo = await (await upload(4, shortVideo, 'video/mp4', 'support')).json();
  const reply = await request(4, `/support/${ticket.id}/messages`, 'POST', {
    message: 'Internal video note',
    internal: true,
    clientRequestId: randomUUID(),
    videoId: privateVideo.id,
  });
  assert.equal(reply.status, 200);
  assert.equal((await request(1, '/media/' + privateVideo.id)).status, 404);
  assert.equal((await request(4, '/media/' + privateVideo.id)).status, 200);
  const detail = await (await request(1, '/support/' + ticket.id)).json();
  assert.equal(detail.messages.length, 1);
  assert.equal(detail.messages[0].video.id, video.id);
});
test('photos between 5 and 10 MB are normalized and a photo over 10 MB gets a clear error', async () => {
  const noise = require('node:crypto').randomBytes(1500 * 1500 * 3);
  const png = await sharp(noise, { raw: { width: 1500, height: 1500, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
  assert(png.length > 5 * 1024 * 1024 && png.length <= 10 * 1024 * 1024);
  const sent = await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
    body: 'Large photo',
    clientMessageId: randomUUID(),
    photos: ['data:image/png;base64,' + png.toString('base64')],
  });
  assert.equal(sent.status, 201);
  assert.match((await sent.json()).photos[0], /^data:image\/webp/);
  const rejected = await request(1, `/messages/conversations/${conversation}/messages`, 'POST', {
    body: 'Too big',
    clientMessageId: randomUUID(),
    photos: ['data:image/png;base64,' + Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64')],
  });
  assert.equal(rejected.status, 413);
  assert.match((await rejected.json()).message, /Each photo must be 10 MB/);
});

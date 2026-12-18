const assert = require('node:assert/strict');
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/config/database');
const originalSecret = process.env.JWT_SECRET;
let client, server, url;
const roles = { 1:'tenant',2:'owner',3:'tenant',4:'owner',5:'admin',6:'tenant',7:'guest' };
before(async () => {
  client = await pool.connect();
  await client.query(`SET search_path=pg_temp,public;
    CREATE TEMP TABLE users(id BIGINT PRIMARY KEY,full_name TEXT,role TEXT,onboarding_profile JSONB,is_active BOOLEAN DEFAULT TRUE,profile_image TEXT,owner_verification_status TEXT DEFAULT 'approved',public_id UUID NOT NULL DEFAULT gen_random_uuid());
    INSERT INTO users(id,full_name,role,is_active) VALUES
      (1,'Tenant One','tenant',TRUE),(2,'Owner Two','owner',TRUE),(3,'Tenant Three','tenant',TRUE),
      (4,'Owner Four','owner',TRUE),(5,'Admin Five','admin',TRUE),(6,'Inactive Tenant','tenant',FALSE),(7,'Guest Seven','guest',TRUE);`);
  await client.query("INSERT INTO users(id,full_name,role,owner_verification_status) VALUES(8,'Pending Owner','owner','pending')");
  const migrations=['messaging.sql','20261105-conversation-inbox-state.sql','20261110-message-photos.sql'];
  for (const name of migrations) {
    const sql=fs.readFileSync(path.join(__dirname,'../../database/migrations',name),'utf8').replaceAll('CREATE TABLE IF NOT EXISTS chat_','CREATE TEMP TABLE IF NOT EXISTS chat_');
    await client.query(sql); await client.query(sql);
  }
  const tables=await client.query("SELECT relpersistence FROM pg_class WHERE oid=ANY(ARRAY['users'::regclass,'chat_conversations'::regclass,'chat_messages'::regclass,'chat_inbox_state'::regclass])");
  assert.equal(tables.rows.length,4); assert(tables.rows.every(t=>t.relpersistence==='t'));
  await require('../helpers/message-revision-table')(client, 'chat_messages');
  await require('../helpers/video-table')(client);
  const filename=require.resolve('../../src/shared/http-helpers');
  const query=(...args)=>client.query(...args);
  require.cache[filename]={id:filename,filename,loaded:true,exports:{db:{query,connect:async()=>({query,release(){}})}}};
  process.env.JWT_SECRET='messaging-inbox-integration-test';
  const app=express(); app.use(express.json({limit:'10mb'}));app.use('/messages',require('../../src/features/messages/messages.routes'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  url=`http://127.0.0.1:${server.address().port}/messages`;
});
beforeEach(async()=>{await client.query('TRUNCATE pg_temp.message_video_uploads,pg_temp.chat_inbox_state,pg_temp.chat_messages,pg_temp.chat_conversations RESTART IDENTITY');});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));client?.release();await pool.end();if(originalSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=originalSecret;});
const request=async(user,route='',method='GET',body)=>{({route,body}=await require('../helpers/public-user-fixture').requestReferences(client,route,body));return fetch(url+route,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({sub:user,role:roles[user]},process.env.JWT_SECRET)},body:body?JSON.stringify(body):undefined});};
async function create(a,b){const response=await request(a,'/conversations','POST',{contactId:b});assert.equal(response.status,200);return Number((await response.json()).id);}
async function send(user,id,body='Hello',key=randomUUID()){const response=await request(user,`/conversations/${id}/messages`,'POST',{body,clientMessageId:key});assert.equal(response.status,201);return response.json();}
async function list(user){return (await request(user,'/conversations')).json();}
async function history(user,id,suffix=''){return (await request(user,`/conversations/${id}/messages`+suffix)).json();}

test('senders can revise chat messages and recipients receive changes to older messages', async () => {
  const conversation = await create(1, 2);
  const original = await send(1, conversation, 'Original text');
  const followUp = await send(2, conversation, 'An owner reply');
  const base = `/conversations/${conversation}/messages/`;
  const path = base + original.id;
  assert.equal((await request(2, path, 'PATCH', { body: 'Not my message', revision: 0 })).status, 404);
  assert.equal((await request(3, path, 'DELETE')).status, 404);
  const edited = await request(1, path, 'PATCH', { body: 'Corrected text', revision: 0 });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).message_revision, 1);
  assert.equal((await request(1, path, 'PATCH', { body: 'Stale edit', revision: 0 })).status, 409);
  assert.equal((await request(2, base + followUp.id, 'PATCH', { body: 'Corrected owner reply', revision: 0 })).status, 200);
  const delta = await history(2, conversation, `?after=${followUp.id}&loadedFrom=${original.id}`);
  assert.deepEqual(delta.map(row => [row.body, row.update_only]), [['Corrected text', true], ['Corrected owner reply', true]]);
  assert.equal((await request(2, path, 'DELETE')).status, 404);
  assert.equal((await request(1, path, 'DELETE')).status, 200);
  const repeat = await request(1, path, 'DELETE');
  assert.equal(repeat.status, 200);
  assert.equal((await repeat.json()).message_revision, 2);
  assert.equal((await request(1, path, 'PATCH', { body: 'Restore text', revision: 2 })).status, 409);
  const [message] = await history(2, conversation);
  assert.equal(message.body, 'Message unsent');
  assert(message.unsent_at);
  assert.deepEqual(message.photos, []);
  assert.equal(message.video, null);
});

test('reactions are private per sender and replies stay linked without exposing unsent quoted text', async () => {
  const conversation = await create(1, 2);
  const original = await send(1, conversation, 'Original question');
  const base = `/conversations/${conversation}/messages`;
  const reaction = base + '/' + original.id + '/reaction';
  assert.equal((await request(3, reaction, 'PUT', { emoji: '❤️' })).status, 404);
  const reacted = await request(2, reaction, 'PUT', { emoji: '❤️' });
  assert.equal(reacted.status, 200);
  assert.equal((await reacted.json()).my_reaction, '❤️');
  const [visible] = await history(1, conversation);
  assert.equal(visible.my_reaction, null);
  assert.equal(visible.message_reactions, undefined);
  assert.deepEqual(visible.reactions, [{ emoji: '❤️', count: 1 }]);
  const reply = await request(2, base, 'POST', { body: 'Specific answer', clientMessageId: randomUUID(), replyToId: original.id });
  assert.equal(reply.status, 201);
  const saved = await reply.json();
  assert.equal(saved.reply.body, 'Original question');
  const unrelated = await create(1, 3);
  assert.equal((await request(1, `/conversations/${unrelated}/messages`, 'POST', {
    body: 'Outside thread', clientMessageId: randomUUID(), replyToId: original.id,
  })).status, 404);
  assert.equal((await request(2, reaction, 'PUT', { emoji: null })).status, 200);
  assert.equal((await request(1, base + '/' + original.id, 'DELETE')).status, 200);
  const rows = await history(2, conversation, `?after=${saved.id}&loadedFrom=${original.id}`);
  assert.equal(rows[1].reply.body, 'Message unsent');
  assert.equal((await request(2, reaction, 'PUT', { emoji: '👍' })).status, 409);
});

test('both roles discover unrelated owners and tenants without exposing admins, inactive accounts or themselves',async()=>{
  for(const user of [1,2]){
    const response=await request(user,'/contacts');assert.equal(response.status,200);
    const contacts=await response.json();assert.deepEqual(contacts.map(c=>Number(c.id)).sort(),[1,2,3,4].filter(id=>id!==user));
    assert(contacts.every(c=>c.email===undefined));
  }
  assert.deepEqual((await (await request(1,'/contacts?q=Three')).json()).map(c=>Number(c.id)),[3]);
});
test('manager account type follows a tenant search through recipient selection and chat',async()=>{
  await client.query(`UPDATE users SET onboarding_profile='{"applicantType":"manager"}' WHERE id=4`);
  try {
    const [person] = await (await request(1,'/contacts?q=Four')).json();
    const recipient = await (await request(1,'/contacts/4')).json();
    await create(1,4);
    const [conversation] = await list(1);
    for (const item of [person,recipient,conversation]) {
      assert.equal(item.account_type,'manager');
      assert.equal(item.role ?? item.contact_role,'owner');
      assert(!('onboarding_profile' in item));
    }
    assert.equal((await (await request(1,'/contacts/2')).json()).account_type,'owner');
    assert.equal((await list(4))[0].account_type,'tenant');
  } finally {
    await client.query('UPDATE users SET onboarding_profile=NULL WHERE id=4');
  }
});
test('all role pairings reuse one conversation when started in either direction',async()=>{
  for(const pair of [[1,2],[1,3],[2,4],[3,4]]){const id=await create(...pair);assert.equal(await create(pair[1],pair[0]),id);}
  assert.equal((await client.query('SELECT count(*)::int AS count FROM chat_conversations')).rows[0].count,4);
});

test('resolves a browse recipient without creating a conversation or exposing private account fields',async()=>{
  const response=await request(1,'/contacts/2');assert.equal(response.status,200);
  const recipient=await response.json();assert.equal(Number(recipient.id),2);assert.equal(recipient.full_name,'Owner Two');
  assert.deepEqual(Object.keys(recipient).sort(),['account_type','full_name','id','profile_image','public_id','role']);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM chat_conversations')).rows[0].n,0);
  for(const id of [1,5,6,7,8,999])assert.equal((await request(1,'/contacts/'+id)).status,404);
  for(const id of ['bad','2tail','0','-1','9007199254740992'])assert.equal((await request(1,'/contacts/'+id)).status,400);
  assert.equal((await request(5,'/contacts/2')).status,403);
  assert.equal((await request(6,'/contacts/2')).status,403);
});
test('only participants can read, archive, delete or mark a conversation read',async()=>{
  const id=await create(1,2);
  for(const [route,method,body] of [[`/conversations/${id}/messages`,'GET'],[`/conversations/${id}`,'PATCH',{archived:true}],[`/conversations/${id}`,'DELETE',{confirmDeletion:true}],[`/conversations/${id}/read`,'POST',{lastMessageId:1}],[`/conversations/${id}/messages`,'POST',{body:'forged',clientMessageId:randomUUID()}]])assert.equal((await request(3,route,method,body)).status,404);
  assert.equal((await request(5,'/contacts')).status,403);assert.equal((await request(6,'/contacts')).status,403);
  for(const target of [5,6,7,999])assert.equal((await request(1,'/conversations','POST',{contactId:target})).status,404);
  assert.equal((await request(1,'/conversations','POST',{contactId:1})).status,404);
});
test('archive and restore are per-user, persisted, and reject invalid input',async()=>{
  const id=await create(1,3);await send(1,id);
  assert.equal((await request(1,`/conversations/${id}`,'PATCH',{archived:true})).status,204);
  assert.equal((await list(1))[0].is_archived,true);assert.equal((await list(3))[0].is_archived,false);
  assert.equal((await request(1,`/conversations/${id}`,'PATCH',{archived:false})).status,204);
  assert.equal((await list(1))[0].is_archived,false);
  assert.equal((await request(1,`/conversations/${id}`,'PATCH',{archived:'yes'})).status,400);
});
test('deletion hides only the actor history and previews, including unread counts',async()=>{
  const id=await create(1,2);await send(2,id,'First');const last=await send(2,id,'Second');
  assert.equal((await list(1))[0].unread_count,2);
  assert.equal((await request(1,`/conversations/${id}`,'DELETE',{})).status,400);
  assert.equal((await request(1,`/conversations/${id}`,'DELETE',{confirmDeletion:true})).status,204);
  assert.deepEqual(await list(1),[]);assert.deepEqual(await history(1,id),[]);assert.equal((await history(2,id)).length,2);
  assert.equal(await create(1,2),id);
  assert.equal((await list(1))[0].unread_count,0);assert.equal((await list(1))[0].last_message,null);
  assert.deepEqual(await history(1,id,`?before=${Number(last.id)+1}`),[]);
});
test('new messages resurface archived/deleted chats while old deleted history stays hidden',async()=>{
  const id=await create(2,4);await send(2,id,'Old');
  await request(2,`/conversations/${id}`,'DELETE',{confirmDeletion:true});await request(4,`/conversations/${id}`,'PATCH',{archived:true});
  const fresh=await send(4,id,'New');
  assert.equal((await list(2))[0].last_message,'New');assert.equal((await list(2))[0].unread_count,1);
  assert.equal((await list(4))[0].is_archived,false);
  assert.deepEqual((await history(2,id)).map(m=>m.body),['New']);assert.equal((await history(4,id)).length,2);
  assert.equal((await request(2,`/conversations/${id}/read`,'POST',{lastMessageId:Number(fresh.id)})).status,204);
  assert.equal((await list(2))[0].unread_count,0);
});
test('retrying an already sent message cannot resurrect a deleted conversation',async()=>{
  const id=await create(1,2),key=randomUUID();await send(2,id,'Same',key);
  await request(1,`/conversations/${id}`,'DELETE',{confirmDeletion:true});await send(2,id,'Same',key);
  assert.deepEqual(await list(1),[]);assert.deepEqual(await history(1,id),[]);
});
test('both participants can delete independently without removing shared messages',async()=>{
  const id=await create(1,3);await send(1,id);
  for(const user of [1,3])assert.equal((await request(user,`/conversations/${id}`,'DELETE',{confirmDeletion:true})).status,204);
  assert.deepEqual(await list(1),[]);assert.deepEqual(await list(3),[]);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM chat_messages')).rows[0].count,1);
});
test('missing bodies, malformed IDs and invalid message cursors are rejected without writes',async()=>{
  const id=await create(1,2);
  for(const [route,method] of [['/conversations','POST'],[`/conversations/${id}`,'PATCH'],[`/conversations/${id}`,'DELETE'],[`/conversations/${id}/messages`,'POST'],[`/conversations/${id}/read`,'POST'],['/conversations/not-an-id','DELETE'],[`/conversations/${id}/messages?after=bad`,'GET']])assert.equal((await request(1,route,method)).status,400);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM chat_messages')).rows[0].count,0);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM chat_inbox_state')).rows[0].count,0);
});

test('message photos are normalized, private, and retries preserve one attachment-bearing message', async () => {
  const sharp = require('sharp');
  const png = await sharp({create:{width:12,height:8,channels:3,background:'#168d70'}}).png().toBuffer();
  const photo = 'data:image/png;base64,' + png.toString('base64');
  const id = await create(1,2);
  const payload = {body:'Regarding: Garden House\n\nPhoto of the room',clientMessageId:randomUUID(),photos:[photo]};
  const response = await request(1,`/conversations/${id}/messages`,'POST',payload);
  assert.equal(response.status,201);
  const message = await response.json();
  assert.equal(message.photos.length,1);
  assert.match(message.photos[0],/^data:image\/webp;base64,/);
  const metadata = await sharp(Buffer.from(message.photos[0].split(',')[1],'base64')).metadata();
  assert.equal(metadata.format,'webp');assert.equal(metadata.exif,undefined);
  const retry = await request(1,`/conversations/${id}/messages`,'POST',payload);
  assert.equal(retry.status,201);assert.equal((await retry.json()).id,message.id);
  assert.deepEqual((await history(2,id))[0].photos,message.photos);
  assert.equal((await request(3,`/conversations/${id}/messages`)).status,404);
  const changed = await request(1,`/conversations/${id}/messages`,'POST',{...payload,photos:[]});
  assert.equal(changed.status,409);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM chat_messages')).rows[0].n,1);
  await request(2,`/conversations/${id}`,'DELETE',{confirmDeletion:true});
  assert.deepEqual(await history(2,id),[]);
  assert.deepEqual((await history(1,id))[0].photos,message.photos);
});

test('an owner can send a private photo update to a tenant without a tenant-initiated conversation', async () => {
  const sharp = require('sharp');
  const png = await sharp({create:{width:12,height:8,channels:3,background:'#168d70'}}).png().toBuffer();
  const recipient = await request(2,'/contacts/1');
  assert.equal(recipient.status,200);
  assert.equal((await recipient.json()).role,'tenant');
  const id = await create(2,1);
  const payload = {body:'Regarding: Garden House · Room 101\n\nRoom update',clientMessageId:randomUUID(),photos:['data:image/png;base64,'+png.toString('base64')]};
  const response = await request(2,`/conversations/${id}/messages`,'POST',payload);
  assert.equal(response.status,201);
  const message = await response.json();
  assert.equal(Number(message.sender_id),2);
  assert.match(message.photos[0],/^data:image\/webp;base64,/);
  assert.deepEqual((await history(1,id))[0].photos,message.photos);
  assert.equal((await list(1))[0].unread_count,1);
  assert.equal((await request(3,`/conversations/${id}/messages`)).status,404);
});

test('invalid, disguised, excessive and oversized photos are rejected without saving a message', async () => {
  const sharp = require('sharp');
  const png = await sharp({create:{width:1,height:1,channels:3,background:'#fff'}}).png().toBuffer();
  const photo = 'data:image/png;base64,' + png.toString('base64');
  const id = await create(1,2);
  for (const photos of [null,{},'photo',[photo,photo,photo,photo],['data:image/svg+xml;base64,PHN2Zz4='],['data:image/png;base64,bm90IGFuIGltYWdl'],['data:image/jpeg;base64,'+Buffer.from([255,216,255,0,255,217]).toString('base64')],['data:image/png;base64,'+Buffer.alloc(2*1024*1024+1).toString('base64')]]) {
    const response=await request(1,`/conversations/${id}/messages`,'POST',{body:'Hello',clientMessageId:randomUUID(),photos});
    assert.equal(response.status,400,JSON.stringify(photos).slice(0,100));
  }
  assert.equal((await client.query('SELECT count(*)::int AS n FROM chat_messages')).rows[0].n,0);
});

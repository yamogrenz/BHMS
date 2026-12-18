const {test}=require('node:test'),assert=require('node:assert/strict');
require('../../src/config/environment');
test('admin log view preserves microsecond pagination, excludes secrets and protects log history in PostgreSQL',{
 skip:!/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
},async()=>{
 const pool=require('../../src/config/database'),express=require('express');const client=await pool.connect();let server;
 try{
  const admin=(await client.query("INSERT INTO users(full_name,email,password_hash,role) VALUES('SYSLOG-FIXTURE','syslog-fixture@example.test','fixture','admin') RETURNING id")).rows[0];
  await client.query(`INSERT INTO auth_events(user_id,event,account_hash,ip_hash,created_at)
    SELECT $1,CASE WHEN i%2=0 THEN 'login_success' ELSE 'login_failed' END,'SECRET_ACCOUNT','SECRET_IP',
    date_trunc('second',NOW())+i*INTERVAL '1 microsecond' FROM generate_series(1,28) i`,[admin.id]);
  await client.query("INSERT INTO lease_change_events(lease_reference,actor_id,action,changes) VALUES('LSE-FIXTURE',$1,'lease_updated',$2::jsonb)",[admin.id,JSON.stringify({'Monthly rent (PHP)':{from:1500,to:1700},'Unexpected field':'SECRET','Lease notes':{changed:true,content:'SECRET'}})]);
  const {createLogger}=require('../../src/shared/system-logger');await createLogger({db:client,output:{error(){}}}).error('request_failed',{requestId:'3c4c3e1c-9a7c-431c-af08-6127b2c24ed5',method:'POST',endpoint:'/api/leases/:id',status:500,durationMs:4,password:'SECRET_PASSWORD'});
  let actor={role:'admin',sub:admin.id,sid:'SECRET_first_session'};const authPath=require.resolve('../../src/shared/auth');require.cache[authPath]={id:authPath,filename:authPath,loaded:true,exports:{authenticateToken:(req,res,next)=>next()}};
  const logs=require('../../src/features/system/system-logs');
  // The finish listener starts the audit write after sending the HTTP response.
  const denialWrites=[];
  const denialDb={query(...args){
    const write=pool.query(...args);
    denialWrites.push(write);
    return write;
  }};
  const app=express();app.use((req,res,next)=>{req.user=actor;next();});app.use('/logs',logs.auditDenials(denialDb),logs(pool));app.use((error,req,res,next)=>res.status(500).json({message:error.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const url=`http://127.0.0.1:${server.address().port}/logs`;
  const read=async query=>{const response=await fetch(url+query);const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));assert(!JSON.stringify(body).includes('SECRET'));return body;};
  let page=await read('?tab=security&category=authentication&q=SYSLOG-FIXTURE');assert.equal(page.entries.length,25);assert.equal(page.totalEntries,28);assert.equal(page.totalPages,2);assert.equal(page.pageSize,25);assert(page.nextCursor);const first=page.entries.map(e=>e.id);
  page=await read('?tab=security&category=authentication&q=SYSLOG-FIXTURE&cursor='+page.nextCursor);assert.equal(page.entries.length,3);assert.equal(page.totalEntries,28);assert.equal(page.totalPages,2);assert.equal(new Set([...first,...page.entries.map(e=>e.id)]).size,28);assert.equal(page.nextCursor,null);
  const failed=await read('?tab=security&result=failure&q=SYSLOG-FIXTURE');assert.equal(failed.entries.length,14);assert.equal(failed.totalEntries,14);assert.equal(failed.totalPages,1);
  const empty=await read('?tab=security&q=NO-SUCH-FIXTURE');assert.deepEqual(empty.entries,[]);assert.equal(empty.totalEntries,0);assert.equal(empty.totalPages,1);
  const activity=await read('?tab=activity&category=leases&q=SYSLOG-FIXTURE');assert.equal(activity.entries[0].details['Monthly rent (PHP)'].to,1700);
  const errors=await read('?tab=errors');const error=errors.entries.find(e=>e.record_reference==='3c4c3e1c-9a7c-431c-af08-6127b2c24ed5');assert(error);assert.equal(error.details.Endpoint,'/api/leases/:id');
  await read('/'+error.source+'/'+error.event_id);
  const accesses=(await client.query('SELECT * FROM system_log_access_events WHERE actor_id=$1',[admin.id])).rows;assert(accesses.some(e=>e.action==='log_details_viewed'));assert(accesses.some(e=>e.action==='logs_viewed'));
  assert.deepEqual(accesses.filter(e=>e.action==='logs_viewed').map(e=>e.log_tab).sort(),['activity','errors','security']);
  assert(!JSON.stringify(accesses).includes('SECRET'));
  actor.sid='SECRET_second_session';
  await Promise.all(Array.from({length:5},()=>read('?tab=security')));
  await read('/'+error.source+'/'+error.event_id);
  const count=async action=>Number((await client.query('SELECT count(*) FROM system_log_access_events WHERE actor_id=$1 AND action=$2',[admin.id,action])).rows[0].count);
  assert.equal(await count('logs_viewed'),4);
  assert.equal(await count('log_details_viewed'),2);
  await client.query(`INSERT INTO system_log_access_events(actor_id,action,log_tab,created_at)
    SELECT $1,'logs_viewed','security',date_trunc('day',now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila'
      - interval '1 day' + i*interval '1 second' FROM generate_series(1,30) i`,[admin.id]);
  const grouped=await read('?tab=security&category=log_access&q=SYSLOG-FIXTURE');
  const group=grouped.entries.find(row=>row.view_count===30);
  assert(group);assert.equal(group.details['Log tab'],'security');
  assert.equal(grouped.totalEntries,6);
  assert.equal(grouped.entries.filter(row=>row.action==='log_details_viewed').length,2);
  const groupUrl='?tab=security&group='+group.event_id;
  const raw=await read(groupUrl);
  assert.equal(raw.totalEntries,30);assert.equal(raw.entries.length,25);
  assert(raw.entries.every(row=>row.view_count===1 && row.action==='logs_viewed'));
  const more=await read(groupUrl+'&cursor='+raw.nextCursor);
  assert.equal(new Set([...raw.entries,...more.entries].map(row=>row.id)).size,30);
  assert.equal(await count('logs_viewed'),34);
  actor={role:'owner',sub:admin.id};assert.equal((await fetch(url)).status,403);actor={role:'tenant',sub:admin.id};assert.equal((await fetch(url+'/error/'+error.event_id)).status,403);
  actor={role:'admin',sub:admin.id,sid:'SECRET_second_session'};
  await Promise.all(denialWrites);
  assert.equal(denialWrites.length,2);
  const denied=await read('?tab=security&result=failure&q=log_access_denied');
  assert.equal(denied.failures,2);assert.equal(denied.entries[0].result,'failure');
  await assert.rejects(client.query('DELETE FROM system_error_events WHERE id=$1',[error.event_id]),e=>e.code==='23514');
  await assert.rejects(client.query("UPDATE system_log_access_events SET action='logs_viewed' WHERE actor_id=$1",[admin.id]),e=>e.code==='23514');
  await assert.rejects(client.query("DELETE FROM lease_change_events WHERE lease_reference='LSE-FIXTURE'"),e=>e.code==='23514');
  await client.query("INSERT INTO system_error_events(event,created_at) VALUES('auth_mail_failed',NOW()-INTERVAL '91 days')");
  await require('../../src/shared/system-logger').cleanup(client);
  assert.equal((await client.query("SELECT 1 FROM system_error_events WHERE created_at<NOW()-INTERVAL '90 days'")).rowCount,0);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));client.release();await pool.end();}
});

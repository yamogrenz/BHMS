const {test,beforeEach,after}=require('node:test');const assert=require('node:assert/strict');
const {sendAvailability,deliverAvailability,processWaitlist,startWaitlistWorker,wakeWaitlistWorkers}=require('../../src/features/rooms/room-waitlist');
const keys=['APP_PUBLIC_URL','RESEND_API_KEY','INVITATION_EMAIL_FROM','NODE_ENV'],saved=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
beforeEach(()=>Object.assign(process.env,{APP_PUBLIC_URL:'https://bhms.example',RESEND_API_KEY:'not-real',INVITATION_EMAIL_FROM:'alerts@example.test',NODE_ENV:'production'}));
after(()=>{for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}});
const row={id:1,email:'tenant@example.test',room_number:'Room 101',boarding_house_name:'Garden House',notification_key:'e2a6bfcc-35f3-4d1e-8121-c347ecf86330'};
test('sends one private one-time notification with a stable retry key and no reservation claim',async()=>{
  let sent;assert.equal(await sendAvailability(row,async(url,request)=>{sent={url,request};return{ok:true,json:async()=>({id:'test-only'})};}),true);
  assert.equal(sent.url,'https://api.resend.com/emails');assert.equal(sent.request.headers['Idempotency-Key'],'room-availability-'+row.notification_key);
  const body=JSON.parse(sent.request.body);assert.deepEqual(body.to,[row.email]);assert.match(body.text,/does not reserve/);assert.match(body.text,/https:\/\/bhms.example\/browse/);assert.match(body.text,/one-time/);
});
test('rejects unconfigured sender, unsafe origin and invalid recipient without attempting delivery',async()=>{
  let calls=0;const fetcher=()=>{calls++;throw Error('must not call');};
  assert.equal(await sendAvailability({...row,email:'not-an-email'},fetcher),false);
  process.env.APP_PUBLIC_URL='http://untrusted.example';assert.equal(await sendAvailability(row,fetcher),false);
  process.env.APP_PUBLIC_URL='https://bhms.example';delete process.env.RESEND_API_KEY;assert.equal(await sendAvailability(row,fetcher),false);assert.equal(calls,0);
});
for(const send of [async()=>({ok:false}),async()=>({ok:true,json:async()=>({})}),async()=>{throw Error('network');}])test('mail rejection, malformed success and network failure are not marked delivered',async()=>assert.equal(await sendAvailability(row,send),false));
test('worker rolls back and releases its connection if delivery persistence fails',async()=>{
  const queries=[];let released=false;
  const client={query:async sql=>{queries.push(sql);if(sql.startsWith('SELECT'))return{rows:[row]};if(sql.startsWith('UPDATE'))throw Error('db');return{rows:[]};},release:()=>released=true};
  await assert.rejects(processWaitlist({connect:async()=>client},{send:async()=>true,limit:1}));assert.equal(queries.at(-1),'ROLLBACK');assert.equal(released,true);
  assert.match(queries.find(sql=>sql.startsWith('SELECT')),/FOR UPDATE OF w SKIP LOCKED/);
});
test('records a safe explanation for the Resend test-sender restriction without exposing recipient data',async()=>{
  const result=await deliverAvailability(row,async()=>({ok:false,status:403,json:async()=>({message:'You can only send testing emails to your own email address (private@example.test). Verify a domain.'})}));
  assert.deepEqual(result,{sent:false,errorCode:'test_sender_restricted'});assert(!JSON.stringify(result).includes('private@example.test'));
});
for(const [status,message,errorCode] of [[403,'The example.test domain is not verified.','sender_domain_unverified'],[401,'Invalid API key.','invalid_email_credentials'],[403,'Permission denied.','email_permission_denied'],[429,'Slow down.','email_rate_limited'],[503,'Unavailable.','email_provider_unavailable']])
  test(`categorizes provider failure ${errorCode} without marking delivery successful`,async()=>assert.deepEqual(await deliverAvailability(row,async()=>({ok:false,status,json:async()=>({message})})),{sent:false,errorCode}));
test('worker checks immediately on startup and lease/room wakeups, then every five seconds',async()=>{
  const timers=[];let queries=0;const db={connect:async()=>({query:async sql=>{if(sql.startsWith('SELECT'))queries++;return{rows:[]};},release(){}})};
  const stop=startWaitlistWorker(db,{setTimer:(callback,delay)=>{const timer={callback,delay,unref(){}};timers.push(timer);return timer;},clearTimer(){},logger:{warn(){}}});
  try{
    assert.equal(timers.at(-1).delay,0);await timers.at(-1).callback();assert.equal(queries,1);assert.equal(timers.at(-1).delay,5000);
    wakeWaitlistWorkers();assert.equal(timers.at(-1).delay,0);await timers.at(-1).callback();assert.equal(queries,2);
  }finally{stop();}
  const count=timers.length;wakeWaitlistWorkers();assert.equal(timers.length,count,'Stopped workers must not respond to lifecycle events');
});
test('a capacity wakeup during delivery queues one follow-up without overlapping sends',async()=>{
  const timers=[];let finish,selected=false,sends=0;
  const pending=new Promise(resolve=>finish=resolve);
  const db={connect:async()=>({query:async sql=>{if(sql.startsWith('SELECT')){if(selected)return{rows:[]};selected=true;return{rows:[row]};}return{rows:[]};},release(){}})};
  const stop=startWaitlistWorker(db,{send:async()=>{sends++;await pending;return true;},setTimer:(callback,delay)=>{const timer={callback,delay,unref(){}};timers.push(timer);return timer;},clearTimer(){},logger:{warn(){}}});
  try{
    const running=timers[0].callback();await new Promise(resolve=>setImmediate(resolve));assert.equal(sends,1);
    wakeWaitlistWorkers();wakeWaitlistWorkers();assert.equal(timers.length,1);finish();await running;
    assert.equal(timers.at(-1).delay,0);await timers.at(-1).callback();assert.equal(sends,1);
  }finally{finish();stop();}
});

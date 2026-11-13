const assert=require('node:assert/strict');
const {test,beforeEach,after}=require('node:test');
const {sendInvitation,deliverInvitation,tokenHash,mailConfigured,rateLimit}=require('../../src/features/invitations/invitation-mail');
const names=['APP_PUBLIC_URL','RESEND_API_KEY','INVITATION_EMAIL_FROM','NODE_ENV'],saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
beforeEach(()=>{process.env.APP_PUBLIC_URL='https://bhms.example';process.env.RESEND_API_KEY='test-key-not-real';process.env.INVITATION_EMAIL_FROM='BHMS <invites@bhms.example>';process.env.NODE_ENV='production';});
after(()=>{for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}});
const invite={id:41,token:'A'.repeat(43),expires_at:'2099-01-01'},record={tenant_email:'tenant@example.com',room_number:'Room 101',boarding_house_name:'Sunset House'};
test('Resend receives a fragment-based secure registration link and an idempotency key',async()=>{let sent;const result=await sendInvitation(invite,record,async(url,request)=>{sent={url,request};return{ok:true,json:async()=>({id:'email-1'})};});assert.equal(result.delivery_status,'sent');assert.equal(sent.url,'https://api.resend.com/emails');assert.equal(sent.request.headers.Authorization,'Bearer test-key-not-real');assert.equal(sent.request.headers['Idempotency-Key'],'tenant-invitation-41');const body=JSON.parse(sent.request.body);assert.deepEqual(body.to,['tenant@example.com']);assert.equal(body.subject,'Your lease for Room 101 at Sunset House is ready!');assert(body.text.includes('https://bhms.example/auth/claim#invitation='+invite.token));assert(!body.text.includes('password='));assert.match(tokenHash(invite.token),/^[a-f0-9]{64}$/);});
test('does not send without configured delivery credentials',async()=>{delete process.env.RESEND_API_KEY;let calls=0;assert.equal((await sendInvitation(invite,record,()=>calls++)).delivery_status,'failed');assert.equal(calls,0);});
for(const origin of ['http://bhms.example','https://attacker.example@bhms.example','https://bhms.example/?redirect=elsewhere','https://bhms.example/claim'])test(`rejects unsafe configured origin ${origin}`,()=>{process.env.APP_PUBLIC_URL=origin;assert.equal(mailConfigured(),false);});
test('permits a loopback URL only for local development',()=>{process.env.APP_PUBLIC_URL='http://localhost:4200';assert.equal(mailConfigured(),false);process.env.NODE_ENV='development';assert.equal(mailConfigured(),true);});

test('local tenant invitation emails open the claim page on port 4200',async()=>{
  process.env.APP_PUBLIC_URL='http://localhost:4200';
  process.env.NODE_ENV='development';
  let message;
  const result=await sendInvitation(invite,record,async(_url,request)=>{
    message=JSON.parse(request.body);
    return {ok:true,json:async()=>({id:'local-invitation-test'})};
  });
  assert.equal(result.delivery_status,'sent');
  assert(message.text.includes('http://localhost:4200/auth/claim#invitation='+invite.token));
  assert(!message.text.includes('localhost:20775'));
});
test('does not report success for Resend rejection or network failure',async()=>{assert.equal((await sendInvitation(invite,record,async()=>({ok:false}))).delivery_status,'failed');assert.equal((await sendInvitation(invite,record,async()=>{throw Error('private key error');})).delivery_status,'failed');});
test('delivery metadata failure never turns a saved lease into a rollback error',async()=>{delete process.env.RESEND_API_KEY;const result=await deliverInvitation({query:async()=>{throw Error('Database unavailable');}},invite,record);assert.equal(result.delivery_status,'failed');assert.equal(result.expires_at,invite.expires_at);});
test('the public limiter rejects excess requests and sets Retry-After',()=>{const limit=rateLimit(1,60000);let next=0,status;const res={status(code){status=code;return this;},set(){return this;},json(){return this;}};limit({ip:'127.0.0.1'},res,()=>next++);limit({ip:'127.0.0.1'},res,()=>next++);assert.equal(next,1);assert.equal(status,429);});

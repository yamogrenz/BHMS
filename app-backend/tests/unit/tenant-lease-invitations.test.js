require('../helpers/password-breach-mock');
const assert=require('node:assert/strict');
const {test,before,after,beforeEach}=require('node:test');
const express=require('express'),jwt=require('jsonwebtoken'),bcrypt=require('bcrypt');
const {tokenHash}=require('../../src/features/invitations/invitation-mail');
process.env.AUTH_DATA_KEY='22'.repeat(32);
process.env.RESEND_API_KEY='synthetic';process.env.INVITATION_EMAIL_FROM='test@example.test';process.env.APP_PUBLIC_URL='http://localhost:4200';
const token='A'.repeat(43),secret=process.env.JWT_SECRET;
process.env.JWT_SECRET='invitation-tests-only';
let state,queries,connections,snapshot,failActivation,changedAfterLock,ip=0;
const user=()=>({id:2,full_name:state.fullName||'Invited tenant',email:'invited@example.com',role:'tenant',is_active:state.active,account_status:state.accountStatus,password_hash:state.passwordHash,phone_number:state.phone});
const invitation=()=>({id:41,tenant_id:2,lease_id:31,used_at:state.used,expires_at:state.expires,email:'invited@example.com',account_status:state.accountStatus,role:state.role,
  lease_status:state.leaseStatus,room_number:'101',boarding_house_name:'Sunset House',start_date:'2026-10-01',end_date:null,monthly_rate:1500,property_rules:'No smoking.'});
const query=async(sql,values=[])=>{
  queries.push({sql,values});
  if(sql.includes('INSERT INTO auth_sessions'))return{rows:[{created_at:new Date(),last_seen_at:new Date(),expires_at:new Date(Date.now()+8*60*60*1000)}],rowCount:1};
  if(sql.startsWith('INSERT INTO auth_rate_limits'))return{rows:[{count:1,retry:60}],rowCount:1};
  if(sql==='BEGIN'){snapshot=structuredClone(state);return{rows:[]};}
  if(sql==='ROLLBACK'){state=snapshot;return{rows:[]};}
  if(sql.startsWith('SELECT i.id')){if(changedAfterLock&&sql.includes('FOR UPDATE'))return{rows:[{...invitation(),used_at:new Date().toISOString()}]};return{rows:values[0]===tokenHash(token)&&!state.missing?[invitation()]:[]};}
  if(sql.startsWith('SELECT DISTINCT room_id'))return{rows:[{room_id:3}]};
  if(sql.startsWith('SELECT l.id,l.booking_id'))return{rows:[{id:31,booking_id:21,room_id:3,tenant_id:2,booking_tenant_id:state.bookingTenant,booking_room_id:3,booking_status:'confirmed',property_status:state.propertyStatus,room_status:'available',room_number:'101',boarding_house_name:'Sunset House',start_date:'2026-10-01',monthly_rate:1500,property_rules:'No smoking.',room_image_urls:state.photos || []}]};
  if(sql.startsWith('SELECT r.id'))return{rows:state.overbooked?[{id:3}]:[]};
  if(sql.startsWith('UPDATE users SET email_verified_at'))return{rows:[],rowCount:1};
  if(sql.startsWith('UPDATE users')){state.accountStatus='active';state.active=true;state.fullName=values[1];state.passwordHash=values[2];state.phone=values[3];return{rows:[user()]};}
  if(sql.startsWith('UPDATE leases')){if(failActivation)throw Error('Private database failure');state.leaseStatus='active';return{rows:[],rowCount:1};}
  if(sql.startsWith('UPDATE tenant_lease_invitations')){state.used=new Date().toISOString();return{rows:[]};}
  if(sql.includes('FROM users WHERE'))return{rows:[user()]};
  if(sql.startsWith('INSERT INTO users'))throw Object.assign(Error('Duplicate'),{code:'23505'});
  return{rows:[],rowCount:1};
};
const db={query,connect:async()=>{connections++;return{query,release(){}};}};
require.cache[require.resolve('../../src/config/database')]={id:require.resolve('../../src/config/database'),filename:require.resolve('../../src/config/database'),loaded:true,exports:db};
let server,url;
before(async()=>{const app=express();app.set('trust proxy',true);app.use(express.json());app.use('/auth',require('../../src/features/auth/auth.routes.js'));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}/auth`;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(secret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=secret;});
beforeEach(()=>{state={accountStatus:'pending_invitation',active:false,role:'tenant',leaseStatus:'pending_verification',used:null,expires:'2099-01-01T00:00:00Z',bookingTenant:2,propertyStatus:'approved'};queries=[];connections=0;failActivation=false;changedAfterLock=false;});
const post=(path,body)=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:4200','X-KALIrent-Session':'1','X-Forwarded-For':`192.0.2.${++ip}`},body:JSON.stringify(body)});
const claim=(changes={})=>post('/tenant-invitations/claim',{legal:require('../helpers/legal-fixture').acknowledgment(),token,fullName:'Maria Santos',phoneNumber:'09171234567',password:'new-password-123',termsAccepted:true,leaseIds:[31],...changes});

test('lease agreement alone cannot claim an invitation without platform legal choices',async()=>{
  for(const legal of [null,{...require('../helpers/legal-fixture').acknowledgment(),privacyAcknowledged:false},{...require('../helpers/legal-fixture').acknowledgment(),termsVersion:'old'}]){
    const result=await claim({legal});assert.equal(result.status,legal?.termsVersion==='old'?409:400);assert.equal(connections,0);assert.equal(state.active,false);
  }
});
test('previews only the invited email and lease information, never a password or token hash',async()=>{const response=await post('/tenant-invitations/preview',{token});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const result=await response.json();assert.equal(result.email,'invited@example.com');assert.equal(result.leases[0].id,31);assert.equal(result.leases[0].property_rules,'No smoking.');assert(!JSON.stringify(result).includes('token_hash'));assert(!JSON.stringify(result).includes('password'));assert.equal(connections,0);});
test('includes each reserved room photo gallery and uses an empty list when no photos exist',async()=>{
  state.photos=['/uploads/room/first.webp','/uploads/room/second.webp'];
  let result=await(await post('/tenant-invitations/preview',{token})).json();assert.deepEqual(result.leases[0].room_image_urls,state.photos);
  state.photos=[];result=await(await post('/tenant-invitations/preview',{token})).json();assert.deepEqual(result.leases[0].room_image_urls,[]);
});
test('claims the same tenant ID, atomically activates its reviewed leases, invalidates invites, and returns a tenant session',async()=>{const response=await claim({email:'attacker@example.com',role:'admin',tenantId:99});assert.equal(response.status,201);const result=await response.json();assert.equal(result.user.id,2);assert.equal(result.user.role,'tenant');assert.equal(result.user.email,'invited@example.com');assert.equal(jwt.verify(result.accessToken,process.env.JWT_SECRET).sub,2);assert.equal(state.leaseStatus,'active');assert.equal(state.active,true);assert((await require('../../src/shared/passwords').verifyPassword('new-password-123',state.passwordHash)).matches);assert(state.used);assert.equal(queries.at(-1).sql,'COMMIT');assert(!queries.some(item=>/^INSERT INTO users|DELETE FROM (users|leases|bookings)/.test(item.sql)));assert(!queries.some(item=>item.values.includes(token)));});
test('a token cannot be replayed after successful claiming',async()=>{assert.equal((await claim()).status,201);assert.equal((await claim()).status,410);});
for(const [name,patch] of Object.entries({expired:{expires:'2000-01-01'},used:{used:'2026-01-01'},missing:{missing:true},claimed:{accountStatus:'active'},wrongRole:{role:'owner'},closedLease:{leaseStatus:'cancelled'}}))test(`rejects ${name} invitations without account writes`,async()=>{Object.assign(state,patch);assert.equal((await claim()).status,410);assert.equal(connections,0);assert(!queries.some(item=>item.sql.startsWith('UPDATE')));});
for(const changes of [{token:'bad'},{token:'B'.repeat(43)},{termsAccepted:false},{leaseIds:[]},{leaseIds:[31,31]},{fullName:''},{password:'short'},{password:'é'.repeat(129)},{phoneNumber:''}])test(`rejects invalid claim ${JSON.stringify(changes).slice(0,50)}`,async()=>{assert([400,410].includes((await claim(changes)).status));assert.equal(connections,0);});
for(const changes of [{bookingTenant:99},{propertyStatus:'suspended'},{overbooked:true}])test(`a changed reservation is rejected safely ${JSON.stringify(changes)}`,async()=>{Object.assign(state,changes);assert.equal((await claim()).status,409);assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(state.accountStatus,'pending_invitation');});
test('refuses to activate leases the recipient did not review',async()=>{assert.equal((await claim({leaseIds:[99]})).status,409);assert.equal(state.accountStatus,'pending_invitation');});
test('rechecks token consumption after acquiring transaction locks',async()=>{changedAfterLock=true;assert.equal((await claim()).status,410);assert.equal(queries.at(-1).sql,'ROLLBACK');assert.equal(state.accountStatus,'pending_invitation');});
test('rolls back account setup if lease activation fails',async()=>{failActivation=true;assert.equal((await claim()).status,500);assert.equal(state.accountStatus,'pending_invitation');assert.equal(state.active,false);assert.equal(state.leaseStatus,'pending_verification');assert.equal(state.used,null);});
test('an administrator toggling is_active cannot bypass pending-account login protection',async()=>{state.active=true;state.passwordHash=await bcrypt.hash('known-password',4);const response=await post('/login',{email:'invited@example.com',password:'known-password'});assert.equal(response.status,401);assert.match((await response.json()).message,/Invalid email or password/);});
test('pending accounts cannot restore an authenticated session',async()=>{state.active=true;const response=await fetch(url+'/me',{headers:{Authorization:`Bearer ${jwt.sign({sub:2,role:'tenant'},process.env.JWT_SECRET)}`}});assert.equal(response.status,401);});
test('ordinary signup cannot claim a placeholder with email alone',async()=>{const response=await post('/signup',{legal:require('../helpers/legal-fixture').acknowledgment(),fullName:'Unverified',email:'invited@example.com',password:'some-new-password',phoneNumber:'09123456789',role:'tenant'});assert.equal(response.status,202);assert.equal(state.accountStatus,'pending_invitation');assert.equal(state.leaseStatus,'pending_verification');});

const assert=require('node:assert/strict');
const {test,before,after,beforeEach}=require('node:test');
const express=require('express'),jwt=require('jsonwebtoken');
const secret=process.env.JWT_SECRET,key=process.env.RESEND_API_KEY;
process.env.JWT_SECRET='lease-invitation-action-tests';delete process.env.RESEND_API_KEY;
let queries,profile,record,recent,changed,tokens;
const query=async(sql,values=[])=>{queries.push({sql,values});
  if(sql.startsWith('SELECT role'))return{rows:profile?[profile]:[]};
  if(sql.startsWith('SELECT l.*'))return{rows:Number(values[1])===7&&record&&!(changed&&sql.includes('FOR UPDATE'))?[record]:[]};
  if(sql.startsWith('SELECT id FROM tenant_lease_invitations'))return{rows:recent?[{id:1}]:[]};
  if(sql.startsWith('INSERT INTO tenant_lease_invitations')){tokens.push(values[2]);return{rows:[{id:51,expires_at:'2099-01-01'}]};}
  return{rows:[],rowCount:1};
};
const db={query,connect:async()=>({query,release(){}})};
let server,url;
before(async()=>{const app=express();app.use(express.json());app.use('/leases',require('../../src/features/leases/lease-invitations')(db,'SELECT l.* FROM leases l JOIN users u ON u.id=l.tenant_id JOIN boarding_houses bh ON bh.id=l.owner_id'));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});url=`http://127.0.0.1:${server.address().port}/leases`;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(secret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=secret;if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key;});
beforeEach(()=>{queries=[];profile=null;record={id:31,booking_id:21,room_id:3,booking_status:'confirmed',tenant_id:2,tenant_email:'invited@example.com',status:'pending_verification',tenant_account_status:'pending_invitation'};recent=false;changed=false;tokens=[];});
const headers=(role='owner',sub=7)=>({'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({role,sub},process.env.JWT_SECRET)}`});
const resend=(role='owner',sub=7)=>fetch(url+'/31/invitation',{method:'POST',headers:headers(role,sub),body:'{}'});
test('owner lookup distinguishes unregistered, registered, pending and unavailable emails without personal data',async()=>{
  for(const [user,status] of [[null,'invitation'],[{role:'tenant',is_active:true,account_status:'active'},'registered'],[{role:'tenant',is_active:false,account_status:'pending_invitation'},'invitation'],[{role:'tenant',is_active:false,account_status:'active'},'unavailable'],[{role:'owner',is_active:true},'unavailable']]){
    profile=user;const response=await fetch(url+'/tenant-status?email=tenant@example.com',{headers:headers()});assert.equal(response.status,200);const result=await response.json();assert.equal(result.status,status);assert.deepEqual(Object.keys(result).sort(),['emailConfigured','status']);
  }
});
test('tenant lookup is owner-only and validates email',async()=>{assert.equal((await fetch(url+'/tenant-status?email=tenant@example.com',{headers:headers('tenant')})).status,403);assert.equal((await fetch(url+'/tenant-status?email=invalid',{headers:headers()})).status,400);assert.equal(queries.length,0);});
test('resend rotates the token after ownership checks and commits before attempting delivery',async()=>{const response=await resend();assert.equal(response.status,200);assert.equal((await response.json()).invitation.delivery_status,'failed');assert.match(tokens[0],/^[a-f0-9]{64}$/);assert(queries.some(item=>item.sql.startsWith('UPDATE tenant_lease_invitations SET used_at')));assert(queries.findIndex(item=>item.sql==='COMMIT')<queries.findIndex(item=>item.sql.includes('SET delivery_status')));assert(!queries.some(item=>/^INSERT INTO (users|leases|bookings)/.test(item.sql)));});
test('another owner cannot discover or resend the invitation',async()=>{assert.equal((await resend('owner',99)).status,404);assert.equal(tokens.length,0);});
test('a tenant cannot resend invitations',async()=>{assert.equal((await resend('tenant')).status,403);assert.equal(queries.length,0);});
test('already active leases cannot receive claim tokens',async()=>{record.status='active';record.tenant_account_status='active';assert.equal((await resend()).status,409);assert.equal(tokens.length,0);assert.equal(queries.at(-1).sql,'ROLLBACK');});
test('a lease ownership change is rechecked inside the transaction',async()=>{changed=true;assert.equal((await resend()).status,409);assert.equal(tokens.length,0);assert.equal(queries.at(-1).sql,'ROLLBACK');});
test('persistent resend cooldown prevents duplicate emails',async()=>{recent=true;assert.equal((await resend()).status,429);assert.equal(tokens.length,0);});
test('unauthenticated callers cannot look up tenants or resend links',async()=>{assert.equal((await fetch(url+'/tenant-status?email=tenant@example.com')).status,401);assert.equal((await fetch(url+'/31/invitation',{method:'POST'})).status,401);assert.equal(queries.length,0);});
const cancel=(body={confirmCancel:true},role='owner',sub=7)=>fetch(url+'/31/invitation/cancel',{method:'POST',headers:headers(role,sub),body:JSON.stringify(body)});
test('cancellation requires explicit confirmation and owner access',async()=>{assert.equal((await cancel({})).status,400);assert.equal((await cancel(undefined,'tenant')).status,403);assert.equal((await cancel(undefined,'owner',99)).status,404);assert(!queries.some(item=>item.sql.startsWith('UPDATE')));});
test('cancels an unclaimed lease atomically, invalidates its links and frees only its reserved slots without deletion',async()=>{const response=await cancel();assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:31,status:'cancelled'});assert(queries.some(item=>item.sql.startsWith('UPDATE bookings')));assert(queries.some(item=>item.sql.startsWith('UPDATE leases')));assert(queries.some(item=>item.sql.startsWith('UPDATE tenant_lease_invitations')));assert(queries.some(item=>item.sql.startsWith('UPDATE rooms')&&item.values[0]===3));assert(!queries.some(item=>/DELETE FROM|UPDATE payments|SET capacity/.test(item.sql)));assert.equal(queries.at(-1).sql,'COMMIT');});
test('cannot cancel an invitation after its lease is active',async()=>{record.status='active';record.tenant_account_status='active';assert.equal((await cancel()).status,409);assert(!queries.some(item=>item.sql.startsWith('UPDATE')));assert.equal(queries.at(-1).sql,'ROLLBACK');});

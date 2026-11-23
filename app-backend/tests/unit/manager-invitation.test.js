const {test}=require('node:test');
const assert=require('node:assert/strict');
const {invitation}=require('../../src/features/property-team/manager-invitation');
test('manager identity requires a valid token or an authenticated email and invitation UUID',async()=>{
 const db={query:()=>{throw Error('Invalid identifiers must not reach SQL');}};
 for(const input of [{},{token:'bad'},{invitationId:'-'.repeat(36),email:'person@example.test'}, {invitationId:'11111111-1111-4111-8111-111111111111'}])
  await assert.rejects(invitation(db,input),e=>e.status===400);
});
test('invitation validation hashes tokens and checks expiry, identity, ownership, and revocation',async()=>{
 const token=require('node:crypto').randomBytes(32).toString('base64url');
 const db={query:async(sql,args)=>{
  assert.notEqual(args[0],token);assert.equal(args[2],'manager@example.test');
  for(const condition of ['i.accepted_at IS NULL','i.revoked_at IS NULL','i.expires_at>NOW()','i.access_expires_at>NOW()','bh.owner_id=i.owner_id','i.email=lower($3)','FOR SHARE OF i,bh,u'])assert(sql.includes(condition));
  return {rows:[]};
 }};
 await assert.rejects(invitation(db,{token,email:'manager@example.test',lock:true}),e=>e.status===409);
});

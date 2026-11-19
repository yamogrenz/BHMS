const assert=require('node:assert/strict');
const users=[{id:1,full_name:'Jamie Tenant',email:'jamie.tenant@example.test',role:'tenant'},{id:3,full_name:'Jamie Owner',email:'jamie.owner@example.test',role:'owner'}];
let account={id:4,role:'admin',full_name:'Support Admin',email:'admin@example.test'},ticket=null,createCount=0,userUnread=0,adminUnread=0;
const now=()=>new Date().toISOString();
function response(request){
 const url=new URL(request.url),p=url.pathname,b=request.postData?.startsWith('{')?JSON.parse(request.postData):{};
 if(['/api/auth/session','/api/auth/activity'].includes(p))return {accessToken:'synthetic-support-contact-session',user:{...account,owner_verification_status:'approved',owner_onboarding_required:false,email_verified_at:now()}};
 if(p==='/api/auth/me')return {user:account,permissions:[]};
 if(p.startsWith('/api/notifications'))return [];
 if(p==='/api/support/recipients'){
  const q=(url.searchParams.get('q')||'').toLowerCase();return account.role==='admin'&&q.length>=2?users.filter(user=>(user.full_name+' '+user.email).toLowerCase().includes(q)):[];
 }
 if(p==='/api/support/contact-user'&&request.method==='POST'){
  assert.equal(account.role,'admin');const recipient=users.find(user=>user.id===Number(b.recipientId));assert(recipient);assert(!b.internal);assert(b.message.length>=10);createCount++;
  ticket={id:40,reference:'SUP-ADMIN-CONTACT-TEST',requester_id:recipient.id,requester_name:recipient.full_name,requester_role:recipient.role,initiated_by_support:true,subject:b.subject,category:b.category,status:'open',version:1,is_archived:false,created_at:now(),updated_at:now(),last_message:b.message,messages:[{id:100,sender_id:account.id,sender_name:account.full_name,sender_role:'admin',body:b.message,photos:b.photos||[],internal:false,created_at:now()}]};
  userUnread=1;adminUnread=0;return {id:ticket.id,reference:ticket.reference};
 }
 if(p==='/api/support'&&request.method==='GET')return ticket&&(account.role==='admin'||account.id===ticket.requester_id)?[{...ticket,messages:undefined,unread_count:account.role==='admin'?adminUnread:userUnread}]:[];
 if(p==='/api/support/40'&&request.method==='GET')return ticket;
 if(p==='/api/support/40/read'){
  assert(b.lastMessageId<=ticket.messages.at(-1).id);if(account.role==='admin')adminUnread=0;else userUnread=0;return {read:true};
 }
 if(p==='/api/support/40/messages'&&request.method==='POST'){
  assert(account.role==='admin'||account.id===ticket.requester_id);ticket.messages.push({id:ticket.messages.at(-1).id+1,sender_id:account.id,sender_name:account.full_name,sender_role:account.role,body:b.message,photos:b.photos||[],internal:false,created_at:now()});
  ticket.last_message=b.message;ticket.updated_at=now();ticket.version++;if(account.role==='admin')userUnread++;else adminUnread++;return {};
 }
 if(p.startsWith('/api/support/'))return [];
}
async function run({send,evaluate,ready,check,input,screenshot,origin,setRole}){
 let count=0;
 const openAs=async user=>{account=user;setRole(user.role);await send('Page.navigate',{url:origin+'/dashboard?tab=support'});await ready('.support-workspace');};
 for(const width of [1440,390,320]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:width<500?740:900,deviceScaleFactor:1,mobile:width<500});
  for(const recipient of users){
   ticket=null;createCount=0;userUnread=adminUnread=0;
   await openAs({id:4,role:'admin',full_name:'Support Admin',email:'admin@example.test'});await ready('.support-new-message');
   assert(await evaluate(`(()=>{const b=document.querySelector('.support-new-message'),r=b.getBoundingClientRect();return r.width>=40&&r.left>=0&&r.right<=innerWidth;})()`));
   await evaluate(`document.querySelector('.support-new-message').click()`);await ready('.support-create[open] #support-recipient-search');
   await check('admin contact search '+width);count++;
   await input('#support-recipient-search','not-a-match');await ready('.support-recipient-status');
   await input('#support-recipient-search','Jamie');await ready('.support-recipient-results button');
   assert.equal(await evaluate(`document.querySelectorAll('.support-recipient-results button').length`),2);
   await evaluate(`[...document.querySelectorAll('.support-recipient-results button')].find(button=>button.textContent.includes(${JSON.stringify(recipient.email)})).click()`);
   await ready('.support-selected-recipient');
   await input('[name=subject]','Your current permit');await input('[name=category]','property');await input('[name=message]','Please upload your current permit. Reply here if you need help.');
   assert.equal(createCount,0);await check('admin contact draft '+width);count++;
   if(recipient.role==='owner')await screenshot('admin-support-new-message-'+width);
   await evaluate(`document.querySelector('.support-create .support-x').click()`);await ready('.editor-confirmation[open]');
   await evaluate(`document.querySelector('.editor-keep-editing').click()`);await ready('.support-create[open]');
   assert(await evaluate(`document.querySelector('.support-selected-recipient').textContent.includes(${JSON.stringify(recipient.email)})&&document.querySelector('[name=message]').value.includes('current permit')`));
   await evaluate(`(()=>{const send=document.querySelector('.support-create footer [type=submit]');send.click();send.click();})()`);await ready('.support-thread[open]');
   assert.equal(createCount,1);assert.equal(await evaluate(`document.querySelectorAll('.support-message').length`),1);
   await check('admin contact sent '+width);count++;
   await openAs(recipient);await ready('.support-record-open');
   assert(await evaluate(`!document.querySelector('.support-new-message')&&!!document.querySelector('.support-record .support-new')&&document.querySelector('.support-record').textContent.includes('Your current permit')`));
   await evaluate(`document.querySelector('.support-record-open').click()`);await ready('.support-thread[open]');
   assert(await evaluate(`document.querySelector('.support-thread').textContent.includes('Started by KALIrent Support')&&document.querySelector('.support-message-admin').textContent.includes('current permit')`));
   await check(recipient.role+' received admin support '+width);count++;
   if(recipient.role==='owner')await screenshot('owner-received-admin-support-'+width);
   await input('#support-reply','I will upload the permit today.');await evaluate(`document.querySelector('.support-reply-composer [messageSend]').click()`);
   await ready('.support-message:not(.support-message-admin)');assert.equal(ticket.messages.length,2);
   await openAs({id:2,role:'tenant',full_name:'Unrelated Tenant',email:'other@example.test'});await ready('.support-empty');
   assert(await evaluate(`!document.querySelector('.support-record-open')&&!document.body.textContent.includes('Your current permit')`));
   await openAs({id:4,role:'admin',full_name:'Support Admin',email:'admin@example.test'});await ready('.support-record .support-new');
   await evaluate(`document.querySelector('.support-record-open').click()`);await ready('.support-thread[open]');
   assert(await evaluate(`document.querySelector('.support-thread').textContent.includes('I will upload the permit today.')`));
   await check('admin receives user support reply '+width);count++;
   console.log('PASS admin contacts '+recipient.role+' and receives reply at '+width);
  }
 }
 return count;
}
module.exports={response,run};

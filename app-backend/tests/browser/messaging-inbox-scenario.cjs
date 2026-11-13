const assert=require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,state}) {
 let checks=0;
 for(const role of ['owner','tenant']) {
  setRole(role);state.archived=false;state.deleted=false;state.actions=[];
  await evaluate('localStorage.setItem("bhms_token","inbox-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify({id:1,role,full_name:'Inbox User',email:'inbox@example.test'}))+');');
  await send('Page.navigate',{url:origin+'/dashboard?tab=messages'});await ready('.conversation-item');
  const click=s=>evaluate('document.querySelector('+JSON.stringify(s)+').click()');
  const layout=async label=>{await check(label+' '+role+' '+width+'x'+height);checks++;};
  await click('.conversation-menu-toggle');await ready('.conversation-row-actions');await layout('conversation actions');
  await click('.conversation-row-actions button');
  await ready('.inbox-views span');
  for(let i=0;i<50&&!(await evaluate('document.querySelector(".inbox-views span").textContent.trim()==="1"'));i++)await new Promise(resolve=>setTimeout(resolve,50));
  assert(state.archived,'Archive is persisted via API');
  assert(await evaluate('!document.querySelector(".conversation-item")'),'Archived conversation leaves Inbox');
  await click('.inbox-views button:last-child');await ready('.conversation-item');await layout('archived folder');
  await click('.conversation-menu-toggle');await ready('.conversation-row-actions');
  assert(await evaluate('document.querySelector(".conversation-row-actions button").textContent.includes("Move to inbox")'));
  await click('.conversation-row-actions button');
  await click('.inbox-views button:first-child');await ready('.conversation-item');
  await click('.conversation-item');await ready('.chat-thread-heading');await layout('thread actions');
  await click('.chat-thread-heading [aria-label="Delete conversation"]');await ready('.conversation-delete-dialog[open]');
  await layout('delete confirmation');
  assert(await evaluate('(()=>{const d=document.querySelector(".conversation-delete-dialog"),r=d.getBoundingClientRect();return d.matches(":modal")&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1})()'),'Delete confirmation fits viewport');
  if([1440,390,320].includes(width))await screenshot('conversation-delete-'+role+'-'+width);
  assert(!state.deleted,'Requesting deletion does not delete before confirmation');
  await click('.keep-conversation');assert(!state.deleted,'Cancel keeps the conversation');
  await click('.chat-thread-heading [aria-label="Delete conversation"]');await ready('.conversation-delete-dialog[open]');await click('.confirm-delete-chat');
  for(let i=0;i<50&&!(await evaluate('!document.querySelector(".chat-thread-heading")'));i++)await new Promise(resolve=>setTimeout(resolve,50));
  assert(state.deleted,'Confirmed deletion calls API');
  assert(await evaluate('!document.querySelector(".conversation-item,.conversation-delete-dialog[open],.chat-thread-heading")'),'Deletion closes the thread and removes the record');
  await click('.inbox-heading .filter-search-button');await ready('.filter-inline-input');
  await evaluate('(()=>{const input=document.querySelector(".filter-inline-input");input.value="Unlinked";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await ready('.directory-person');await layout('people directory');
  if([1440,390].includes(width))await screenshot('people-directory-'+role+'-'+width);
  await click('.directory-person');await ready('.selected-recipient');await layout('directory recipient');
  assert(await evaluate('document.querySelector(".selected-recipient").textContent.includes("Unlinked Person")'),'Unrelated same-role person is selected');
  assert(await evaluate('!!document.querySelector(".new-message-body textarea")'),'Recipient search opens compose');
  console.log('PASS '+role+' directory, archive, restore and delete '+width+'x'+height);
 }
 return checks;
}
module.exports={run};

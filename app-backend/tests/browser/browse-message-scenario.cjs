const assert=require('node:assert/strict');
const discovery=require('./property-discovery-scenario.cjs');
let writes=[];
function response(endpoint,request,photo){
 const base=discovery.response(endpoint,request,photo);if(base!==undefined)return base;
 if(endpoint==='/api/property-team/10/inquiries'&&request.method==='POST'){
   writes.push({type:'inquiry',body:JSON.parse(request.postData)});return {threadId:'42'};
 }
 if(endpoint==='/api/property-team/properties')return [{id:'10',name:'Kalibo Garden Boarding House',relationship:'tenant',permissions:['messages']}];
 const thread={id:'42',tenant_name:'Tenant',room_number:'101',source:'Inquiry'};
 if(endpoint==='/api/property-team/10/threads')return [thread];
 if(endpoint==='/api/property-team/10/threads/42')return {thread,hasMore:false,messages:[
   {id:1,body:'Can I arrange a visit?',mine:true,sender_role:'Tenant',sender_name:'Tenant'},
   {id:2,body:'Yes, tomorrow.',mine:false,sender_role:'Manager',sender_name:'Alex Rivera'}
 ]};
 if(/^\/api\/messages\/contacts\/\d+$/.test(endpoint))return {id:1,full_name:'Alex Garden Owner',role:'owner'};
 if(endpoint==='/api/messages/conversations'&&request.method==='POST'){writes.push({type:'conversation',body:JSON.parse(request.postData)});return {id:27};}
 if(endpoint==='/api/messages/conversations/27/messages'&&request.method==='POST'){const body=JSON.parse(request.postData);writes.push({type:'message',body});return {id:98,sender_id:9,body:body.body,photos:body.photos||[],created_at:new Date().toISOString(),client_message_id:body.clientMessageId};}
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,owner,setRole}){
 writes=[];setRole('tenant','');
 await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
 await send('Page.navigate',{url:origin+'/browse'});await ready('.browse-room-grid .room-card');
 await evaluate(`document.querySelectorAll('.browse-views button')[1].click()`);await ready('.property-card');
 await evaluate(`document.querySelector('.property-card').click()`);await ready('.property-detail-heading');
 // Find by label so gallery and room actions remain independent of their positioning.
 await evaluate(`(()=>{const b=[...document.querySelectorAll('app-property-discovery button')].find(b=>b.textContent.trim()==='Message property');b.focus();b.click();})()`);
 await ready('.browse-message[open] textarea');
 await ready('.browse-message .audience-help');
 await evaluate(`document.querySelector('.browse-message .audience button:last-child').click()`);
 await ready('.browse-message .recipient strong');
 assert.equal(writes.length,0,'Opening compose must not create a chat');
 assert(await evaluate(`location.pathname==='/browse'&&document.querySelector('.browse-message .context strong').textContent==='Kalibo Garden Boarding House'`));
 await check(`browse property composer ${width}x${height}`);
 assert(await evaluate(`(()=>{const d=document.querySelector('.browse-message').getBoundingClientRect();return d.top>=0&&d.bottom<=innerHeight+1&&d.left>=0&&d.right<=innerWidth+1;})()`),'Composer must fit viewport');
 if(width<=600)assert(await evaluate(`Math.abs(document.querySelector('.browse-message').getBoundingClientRect().bottom-innerHeight)<2`),'Mobile composer is a bottom sheet');
 if([390,1920].includes(width))await screenshot('browse-message-'+width);
 await evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=80;canvas.height=60;const context=canvas.getContext('2d');context.fillStyle='#16796d';context.fillRect(0,0,80,60);const data=canvas.toDataURL('image/png');const bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'enquiry.png',{type:'image/png'}));const input=document.querySelector('.browse-message input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await ready('.browse-message .attachment img');
 await check(`browse message photo attachments ${width}x${height}`);
 await evaluate(`document.querySelector('.browse-message .photo-preview').click()`);
 await ready('.room-photo-viewer[open]');
 await check(`browse message enlarged attachment ${width}x${height}`);
 await evaluate(`document.querySelector('.room-photo-viewer[open] .photo-viewer-close').click()`);
 if([390,1920].includes(width))await screenshot('browse-message-photos-'+width);
 await evaluate(`(()=>{const t=document.querySelector('#browse-message-body');t.value='Is there a shared kitchen?';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`document.querySelector('.browse-message .dismiss').click()`);await ready('.editor-confirmation[open]');
 await check(`browse message draft confirmation ${width}x${height}`);
 await evaluate(`document.querySelector('.editor-keep-editing').click()`);await ready('.browse-message[open]');
 assert.equal(await evaluate(`document.querySelector('#browse-message-body').value`),'Is there a shared kitchen?');
 await evaluate(`document.querySelector('.browse-message [type=submit]').click()`);await ready('.browse-message .sent-state');
 assert.equal(writes.length,2);assert.equal(writes[1].body.body,'Regarding: Kalibo Garden Boarding House\n\nIs there a shared kitchen?');
 assert.equal(writes[1].body.photos.length,1);assert.match(writes[1].body.photos[0],/^data:image\/png;base64,/);
 assert(await evaluate(`location.pathname==='/browse'&&!!document.querySelector('.property-detail-heading')`));
 await check(`browse sent confirmation ${width}x${height}`);
 await evaluate(`document.querySelector('.browse-message .secondary').click()`);await ready('.property-detail-heading');
 assert(await evaluate(`!document.querySelector('app-message-owner')&&document.body.style.overflow!== 'hidden'`),'Closing composer restores browse scroll');
 await evaluate(`document.querySelector('.property-room .room-open').click()`);await ready('.room-details-card');
 await evaluate(`(()=>{const b=document.querySelector('.room-details-card .detail-message');b.focus();b.click();})()`);await ready('.browse-message[open]');
 assert(await evaluate(`document.querySelector('.browse-message .context strong').textContent.endsWith('Room 101')&&!!document.querySelector('.room-details-card')`));
 await check(`browse room composer ${width}x${height}`);
 await evaluate(`(()=>{const t=document.querySelector('#browse-message-body');t.value='A draft to discard';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`document.querySelector('.browse-message .dismiss').click()`);await ready('.editor-confirmation[open]');
 await evaluate(`document.querySelector('.editor-confirm-action').click()`);await ready('.room-details-card');
 assert(await evaluate(`!document.querySelector('app-message-owner')&&document.body.style.overflow==='hidden'`),'Room details stay open and locked underneath');
 await evaluate(`document.querySelector('.room-details-card .detail-message').click()`);await ready('.browse-message[open]');
 assert.equal(await evaluate(`document.querySelector('#browse-message-body').value`),'');
 await evaluate(`(()=>{const t=document.querySelector('#browse-message-body');t.value='Can I arrange a visit?';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`document.querySelector('.browse-message [type=submit]').click()`);await ready('.browse-message .sent-state');
 await evaluate(`document.querySelector('.browse-message .primary').click()`);await ready('.app-shell');
 assert.equal(writes.length,3);
 assert.equal(writes[2].type,'inquiry');
 assert.equal(writes[2].body.roomId,1);
 assert.equal(writes[2].body.body,'Can I arrange a visit?');
 assert(await evaluate(`location.pathname==='/dashboard'&&new URLSearchParams(location.search).get('inbox')==='team'&&new URLSearchParams(location.search).get('teamThread')==='42'`));
 await ready('.team-messages [data-role="Manager"]');
 assert(await evaluate(`document.querySelector('.team-messages').textContent.includes('Alex Rivera')`));
 console.log(`PASS browse messaging, photo uploads, enlarged previews, draft protection and contextual send ${width}x${height}`);return 7;
}
module.exports={response,run};

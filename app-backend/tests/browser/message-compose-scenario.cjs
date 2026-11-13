const assert = require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,writes,targets}) {
  let checks=0;
  for(const role of ['owner','tenant']) {
    setRole(role);
    writes.length=0;targets.length=0;
    await evaluate('localStorage.setItem("bhms_token","compose-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify({id:1,role,full_name:'Message User',email:'message@example.test'}))+');');
    await send('Page.navigate',{url:origin+'/dashboard?tab=messages'});
    await ready('.inbox-heading .filter-search-button');
    const click=s=>evaluate('document.querySelector('+JSON.stringify(s)+').click()');
    const type=(s,text)=>evaluate('(()=>{const input=document.querySelector('+JSON.stringify(s)+');input.value='+JSON.stringify(text)+';input.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await check('message header '+role+' '+width+'x'+height); checks++;
    const header=await evaluate('(()=>{const search=document.querySelector(".inbox-heading .filter-search-button").getBoundingClientRect(),add=document.querySelector(".new-chat").getBoundingClientRect();return {search:{left:search.left,right:search.right,center:(search.top+search.bottom)/2},add:{left:add.left,right:add.right,center:(add.top+add.bottom)/2}}})()');
    assert(Math.abs(header.search.center-header.add.center)<2&&header.search.right<=header.add.left&&header.add.left-header.search.right<=12,'Search sits beside new message '+JSON.stringify(header));
    await click('.inbox-heading .filter-search-button');await ready('.filter-inline-input');
    await check('message search '+role+' '+width+'x'+height);checks++;
    assert(await evaluate('document.querySelector(".filter-inline-input").getBoundingClientRect().width>=100'),'Inline chat search fits');
    await click('.inbox-heading .filter-search-button');
    if(width>700){await click('.chat-welcome button');await ready('.new-message-form');await click('[aria-label="Close new message"]');}
    await click('.new-chat'); await ready('.new-message-form');
    assert(await evaluate('!document.querySelector(".recipient-options,.recipient-option")'),'Empty recipient input has no suggestions');
    await check('new message '+role+' '+width+'x'+height);checks++;
    assert(await evaluate('document.querySelector(".new-message-panel").getBoundingClientRect().width>0'),'New form visible');
    assert(await evaluate('document.querySelector(".compose-send").disabled'),'No send without recipient and body');
    assert.equal(targets.length,0,'No empty chat created on opening');
    if([1440,390].includes(width))await screenshot('new-message-'+role+'-'+width);
    await type('#new-message-to','Maria'); await ready('.recipient-option');
    assert(await evaluate('[...document.querySelectorAll(".recipient-option strong")].every(name=>name.textContent.toLowerCase().includes("maria"))'),'Suggestions match the typed account name');
    await type('#new-message-to','');
    assert(await evaluate('!document.querySelector(".recipient-options,.recipient-option")'),'Clearing recipient input hides suggestions');
    await type('#new-message-to','Maria');await ready('.recipient-option');
    await click('.recipient-option');await ready('.selected-recipient');
    assert.equal(targets.length,0,'Recipient selection does not create a chat');
    await type('#new-message-body','Hello, I would like to discuss my room.');
    await check('message ready '+role+' '+width+'x'+height);checks++;
    const sendState=await evaluate('(()=>{const button=document.querySelector(".compose-send"),r=button.getBoundingClientRect(),panel=document.querySelector(".messenger").getBoundingClientRect();return {disabled:button.disabled,top:r.top,bottom:r.bottom,width:r.width,height:r.height,viewport:innerHeight,panel:{top:panel.top,bottom:panel.bottom}}})()');
    if(sendState.disabled||sendState.bottom>height+1)await screenshot('new-message-footer-debug');
    assert(!sendState.disabled&&sendState.bottom<=height+1&&sendState.width>=44&&sendState.height>=44,'Send remains visible and enabled '+JSON.stringify(sendState));
    await click('.compose-send');await ready('.chat-thread-heading');
    assert.deepEqual(targets,[2]);
    assert.equal(writes.length,1);assert.equal(writes[0].body,'Hello, I would like to discuss my room.');
    assert(await evaluate('new URL(location.href).searchParams.get("conversation")==="1"&&!document.querySelector(".new-message-form")'),'Sent message opens its conversation');
    await check('message sent '+role+' '+width+'x'+height);checks++;
    await click('.new-chat');await ready('.new-message-form');
    assert(await evaluate('document.querySelector("#new-message-body").value===""&&!!document.querySelector("#new-message-to")'),'Next compose opens empty');
    await click('[aria-label="Close new message"]');await ready('.chat-thread-heading');
    console.log('PASS '+role+' message compose '+width+'x'+height);
  }
  return checks;
}
module.exports={run};

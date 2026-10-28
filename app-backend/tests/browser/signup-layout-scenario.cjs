const assert=require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  setRole('guest');let checks=0;
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');`);
  await send('Page.navigate',{url:origin+'/auth/signup'});await ready('.sign-up-shell app-signup');
  async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function fits(label) {
    await check(`compact signup ${label} ${width}x${height}`);checks++;
    const geometry=await evaluate(`(()=>{const d=document.documentElement;return {height:innerHeight,scroll:d.scrollHeight,width:innerWidth,scrollWidth:d.scrollWidth,controls:[...document.querySelectorAll('app-signup input,app-signup button,.sign-up-shell .home-link')].map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute('name')||el.textContent.trim()||el.getAttribute('aria-label'),left:r.left,right:r.right,top:r.top,bottom:r.bottom};})};})()`);
    assert(geometry.scroll<=height+1&&geometry.scrollWidth<=width+1,`${label}: signup must fit without page scroll: ${JSON.stringify(geometry)}`);
    assert(geometry.controls.every(r=>r.top>=0&&r.bottom<=height&&r.left>=0&&r.right<=width),`${label}: all signup fields and buttons must remain visible: ${JSON.stringify(geometry)}`);
    assert(await evaluate(`getComputedStyle(document.documentElement).overflowY!=='hidden' && getComputedStyle(document.body).overflowY!=='hidden'`),'Do not hide overflowing form content');
  }
  async function fill(){await evaluate(`(()=>{for(const [name,value] of [['fullName','Alex Example'],['email','tenant@example.test'],['phoneNumber','09171234567'],['password','sample-password']]){const f=document.querySelector('app-signup [name="'+name+'"]');f.value=value;f.dispatchEvent(new Event('input',{bubbles:true}));}})()`);await ready('app-signup .primary:not(:disabled)');}
  await fits('account choice');
  if([1920,390].includes(width))await screenshot(`compact-signup-choice-${width}-${height}`);
  await click('.role-option');await ready('app-signup [name="fullName"]');await fill();await fits('tenant form');
  await click('app-signup .password-toggle');await ready('app-signup [name="password"][type="text"]');assert(await evaluate(`document.querySelector('[name="password"]').value==='sample-password'`));await click('app-signup .password-toggle');
  if([1920,390,320,844].includes(width))await screenshot(`compact-signup-tenant-${width}-${height}`);
  await click('app-signup .primary');await ready('app-signup .form-message');await fits('tenant error');
  assert(await evaluate(`document.querySelector('.form-message').getAttribute('role')==='alert' && document.querySelector('.form-message').textContent.includes('already registered') && !document.querySelector('app-signup .primary').disabled`));
  await click('.back-choice button');await ready('.role-option');await evaluate(`document.querySelectorAll('.role-option')[1].click()`);await ready('[name="fullName"]');await fill();await fits('owner account');
  await click('app-signup .primary');await ready('app-signup [name="governmentId"]');await fits('owner verification');
  await click('app-signup .primary');await ready('app-signup .form-message');await fits('missing documents');
  await evaluate(`(()=>{for(const name of ['governmentId','businessDocuments']){const input=document.querySelector('[name="'+name+'"]'),data=new DataTransfer();data.items.add(new File([new Uint8Array([137,80,78,71])],'document.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
  await ready('app-signup .verification-step');
  assert(await evaluate(`document.querySelector('[name="governmentId"]').closest('label').textContent.includes('ID ready') && document.querySelector('[name="businessDocuments"]').closest('label').textContent.includes('1 document')`));
  await fits('documents selected');
  if([1920,390,320,844,568].includes(width))await screenshot(`compact-signup-owner-documents-${width}-${height}`);
  await click('app-signup .primary');await ready('app-signup .form-message');await fits('owner server error');
  await click('.secondary-button');await ready('[name="fullName"]');assert(await evaluate(`document.querySelector('[name="fullName"]').value==='Alex Example' && document.querySelector('[name="email"]').value==='tenant@example.test'`));
  await click('.back-choice button');await ready('.role-option');await click('.switch-copy button');await ready('app-login');assert(await evaluate(`document.querySelector('.sign-in-shell') && !document.querySelector('.sign-up-shell')`));
  console.log(`PASS ${width}x${height}: compact account choice, tenant signup, owner steps, document selection, errors and navigation`);return checks;
}
module.exports={run};

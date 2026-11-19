const assert = require('node:assert/strict');
const password = 'tangerine fjord lanterns 9082';
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  setRole('guest');let checks=0;
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear()`);
  await send('Page.navigate',{url:origin+'/auth/signup'});await ready('.sign-up-shell app-signup');
  const click=async selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  async function layout(label){
    await check(`signup ${label} ${width}x${height}`);checks++;
    assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1&&getComputedStyle(document.documentElement).overflowY!=='hidden'&&getComputedStyle(document.body).overflowY!=='hidden'`),'Registration must remain horizontally bounded and vertically accessible');
  }
  await layout('account choice');
  for(const [index,role] of [[0,'tenant'],[1,'owner']]){
    await evaluate(`document.querySelectorAll('.role-option')[${index}].click()`);await ready('app-signup [name="fullName"]');
    await evaluate(`document.querySelectorAll('app-legal-acknowledgment input').forEach(input=>{if(input.checked)input.click()})`);
    await evaluate(`(()=>{for(const [name,value] of ${JSON.stringify([['fullName','Alex Example'],['email',role+'@example.test'],['phoneNumber','09171234567'],['password',password]])}){const input=document.querySelector('app-signup [name="'+name+'"]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
    assert(await evaluate(`document.querySelector('app-signup .primary').disabled`),'Registration must require both legal choices');
    await evaluate(`document.querySelectorAll('app-legal-acknowledgment input').forEach(input=>input.click())`);await ready('app-signup .primary:not(:disabled)');
    await click('app-signup .password-toggle');assert.equal(await evaluate(`document.querySelector('[name="password"]').type`),'text');
    assert.equal(await evaluate(`document.querySelector('[name="password"]').value`),password);await click('app-signup .password-toggle');
    await layout(role+' form');await click('app-signup .primary');await ready('app-signup [name="code"]');
    assert(await evaluate(`(()=>{const field=document.querySelector('app-signup [name="code"]').getBoundingClientRect(),button=document.querySelector('app-signup .primary').getBoundingClientRect();return Math.abs(field.left-button.left)<=1&&Math.abs(field.right-button.right)<=1;})()`),'The email verification input must match the verify button width');
    assert(await evaluate(`document.querySelector('app-signup h2').textContent.includes('Check your email')&&!document.querySelector('app-signup [name="password"]')&&!document.querySelector('[name="governmentId"]')`),'Both roles verify email before profile/identity setup');
    assert(await evaluate(`document.querySelector('app-signup .primary').disabled`),'An empty verification code must not submit');
    await evaluate(`(()=>{const input=document.querySelector('app-signup [name="code"]');input.value='123456';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);await ready('app-signup .primary:not(:disabled)');
    await click('app-signup .primary');await ready('app-signup .form-message');
    assert(await evaluate(`document.querySelector('app-signup .form-message').textContent.includes('Incorrect code')&&!!document.querySelector('app-signup [name="code"]')`),'An invalid email code must keep the verification form open');
    await layout(role+' verification retry');if([1440,1920,390,320,844].includes(width))await screenshot('signup-'+role+'-'+width+'-'+height);
    await evaluate(`[...document.querySelectorAll('app-signup button')].find(button=>button.textContent.trim()==='Back').click()`);await ready('app-signup [name="fullName"]');
    assert.equal(await evaluate(`document.querySelector('[name="fullName"]').value`),'Alex Example');assert.equal(await evaluate(`document.querySelector('[name="password"]').value`),'');
    await click('.back-choice button');await ready('.role-option');
  }
  await click('.switch-copy button');await ready('app-login');
  console.log(`PASS ${width}x${height}: tenant/owner signup, legal choices, password visibility, email verification and retry`);return checks;
}
module.exports={run};

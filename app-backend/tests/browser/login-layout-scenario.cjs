const assert=require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  setRole('guest');let checks=0;
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear();`);
  await send('Page.navigate',{url:origin+'/auth/login'});await ready('.sign-in-shell app-login');
  async function fits(label) {
    await check(`compact sign in ${label} ${width}x${height}`);checks++;
    const geometry=await evaluate(`(()=>{const d=document.documentElement;return {height:innerHeight,scroll:d.scrollHeight,width:innerWidth,scrollWidth:d.scrollWidth,controls:[...document.querySelectorAll('app-login input,app-login button,.sign-in-shell .home-link')].map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute('name')||el.textContent.trim()||el.getAttribute('aria-label'),left:r.left,right:r.right,top:r.top,bottom:r.bottom};})};})()`);
    assert(geometry.scroll<=geometry.height+1&&geometry.scrollWidth<=geometry.width+1,`${label}: sign in must fit without page scroll: ${JSON.stringify(geometry)}`);
    assert(geometry.controls.every(r=>r.top>=0&&r.bottom<=height&&r.left>=0&&r.right<=width),`${label}: all form controls and navigation must remain visible`);
    assert(await evaluate(`getComputedStyle(document.documentElement).overflowY!=='hidden' && getComputedStyle(document.body).overflowY!=='hidden'`),'Fit the content instead of hiding page overflow');
  }
  await fits('default');
  if([1920,1366,390,320,844].includes(width))await screenshot(`compact-login-${width}-${height}`);
  await evaluate(`(()=>{for(const [name,value] of [['email','tenant@example.test'],['password','sample-password']]){const f=document.querySelector('app-login [name="'+name+'"]');f.value=value;f.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
  await evaluate(`document.querySelector('.password-toggle').click()`);await ready('app-login [name="password"][type="text"]');
  assert(await evaluate(`document.querySelector('[name="password"]').value==='sample-password' && document.querySelector('.password-toggle').getAttribute('aria-label')==='Hide password'`));
  await evaluate(`document.querySelector('.password-toggle').click()`);await ready('app-login [name="password"][type="password"]');
  await evaluate(`document.querySelector('app-login .primary').click()`);await ready('app-login .form-message');
  assert(await evaluate(`document.querySelector('.form-message').getAttribute('role')==='alert' && document.querySelector('.form-message').textContent.includes('incorrect')`));
  await fits('validation message');
  if([390,844].includes(width))await screenshot(`compact-login-error-${width}-${height}`);
  await evaluate(`document.querySelector('app-login .link-button').click()`);await ready('app-signup');
  assert(await evaluate(`!document.querySelector('.sign-in-shell') && document.querySelector('.home-link').getAttribute('href')==='/'`),'Signup must retain its own layout and navigation');
  await evaluate(`document.querySelector('.home-link').click()`);await ready('app-home');
  console.log(`PASS ${width}x${height}: sign in fits without scroll, password toggle, error and navigation`);return checks;
}
module.exports={run};

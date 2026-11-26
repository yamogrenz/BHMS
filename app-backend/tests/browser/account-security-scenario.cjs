const assert = require('node:assert/strict');
const password = 'correct fixture passphrase 9082';
let user, accepted = [], denied = [];
function failure(request) {
  const endpoint = new URL(request.url).pathname;
  if (!['POST','PUT'].includes(request.method)) return null;
  const body = JSON.parse(request.postData || '{}');
  if ((endpoint === '/api/auth/step-up/request' || endpoint === '/api/auth/password-change/request') && body.currentPassword !== password) {
    denied.push(endpoint);
    return { status: 403, body: { code: 'CURRENT_PASSWORD_INVALID', message: 'Current password is incorrect. Try again.' } };
  }
  if (endpoint === '/api/auth/mfa/verify' && body.code !== '123456') {
    denied.push(endpoint);
    return { status: 400, body: { message: 'The code is incorrect. Try a current code.' } };
  }
  if(endpoint === '/api/auth/password-change/confirm' && body.code !== '123456') {
    denied.push(endpoint);
    return {status:400,body:{code:'PASSWORD_CHANGE_CODE_INVALID',message:'Incorrect code. 4 attempts left.'}};
  }
  return null;
}
function response(endpoint, request) {
  if(endpoint === '/api/auth/sessions') return [{ id:'fixture-device', current:true, user_agent:'Test browser on this device' }];
  if(endpoint === '/api/auth/step-up/request') {
    assert.deepEqual(JSON.parse(request.postData), {action:'authenticator-setup',currentPassword:password}); accepted.push(endpoint);
    return { challenge:'fixture-identity-check', method:'email', maskedEmail:'q***@example.test' };
  }
  if(endpoint === '/api/auth/step-up/verify') {
    assert.deepEqual(JSON.parse(request.postData), {challenge:'fixture-identity-check',code:'123456'}); accepted.push(endpoint);
    return { grant:'fixture-identity-grant' };
  }
  if(endpoint === '/api/auth/mfa/setup') {
    assert.deepEqual(JSON.parse(request.postData), {grant:'fixture-identity-grant'}); accepted.push(endpoint);
    return { setup:{secret:'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'}, challenge:'fixture-enrollment-challenge' };
  }
  if(endpoint === '/api/auth/mfa/verify') {
    assert.deepEqual(JSON.parse(request.postData),{challenge:'fixture-enrollment-challenge',code:'123456'}); accepted.push(endpoint);
    user={...user,mfa_enabled:true};return { user,accessToken:'synthetic-browser-session',recoveryCodes:['1234567890ABCDEF','0987654321FEDCBA'] };
  }
  if(endpoint === '/api/auth/password-change/request') {
    const body=JSON.parse(request.postData);assert.equal(body.currentPassword,password);assert(body.password.length>=15);accepted.push(endpoint);
    const now=Date.now();return {challenge:'fixture-password-change',maskedEmail:user.email.slice(0,1)+'***@example.test',serverNow:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),resendAvailableAt:new Date(now+60000).toISOString()};
  }
  if(endpoint === '/api/auth/password-change/confirm') {
    assert.deepEqual(JSON.parse(request.postData),{challenge:'fixture-password-change',code:'123456'});accepted.push(endpoint);return {message:'Password changed. Sign in again.'};
  }
  if(endpoint === '/api/auth/password-change/cancel') {
    assert.equal(JSON.parse(request.postData).challenge,'fixture-password-change');accepted.push(endpoint);return {};
  }
  if(endpoint.startsWith('/api/users/') && request.method === 'PUT') {
    throw Error('Dashboard password changes must use email verification.');
  }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  let checks = 0; accepted=[];denied=[];
  async function fill(selector,value){await evaluate(`(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
  async function openAction(action){
    if(await evaluate(`!!document.querySelector('app-account-security')`)){await evaluate(`document.querySelector('.security-back').click()`);await ready('.toolbar-security[open]');}
    else if(!await evaluate(`!!document.querySelector('.toolbar-security')`)){await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);await ready('.toolbar-security');}
    if(!await evaluate(`document.querySelector('.toolbar-security').open`)){await evaluate(`document.querySelector('.toolbar-security summary').click()`);await ready('.toolbar-security[open]');}
    await evaluate(`document.querySelector('[data-security-action="'+${JSON.stringify(action)}+'"]').click()`);await ready('app-account-security');
    assert(await evaluate(`!document.querySelector('.toolbar-panel')&&!document.querySelector('app-account-privacy')`));
  }
  for(const role of ['tenant','owner','admin']) {
    user={id:role==='admin'?99:role==='owner'?1:2,role,full_name:'Security test '+role,email:role+'@example.test',owner_verification_status:'approved',email_verified_at:'2026-11-01T00:00:00Z'};
    setRole(role,'overview');
    await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});localStorage.setItem('bhms_token','security-fixture');`);
    await send('Page.navigate',{url:origin+'/dashboard'});
    await ready('[aria-label="Open account menu"]');
    await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);
    await ready('.toolbar-account-action');
    await evaluate(`document.querySelector('.toolbar-signout').click()`);
    await ready('app-action-confirmation dialog[open]');
    assert(await evaluate(`document.querySelector('app-action-confirmation h2').textContent==='Sign out?'&&document.activeElement===document.querySelector('app-action-confirmation .action-cancel')`));
    await check('Sign-out confirmation '+role+' '+width+'x'+height);checks++;
    if(role==='owner'&&width===390)await screenshot('dashboard-signout-confirmation-'+width);
    await evaluate(`document.querySelector('app-action-confirmation .action-cancel').click()`);
    await ready('body:not(:has(app-action-confirmation))');
    assert(await evaluate(`location.pathname==='/dashboard'&&document.activeElement===document.querySelector('[aria-label="Open account menu"]')`));
    await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);
    await ready('.toolbar-account-action');
    await openAction('devices');await ready('.security-devices');
    await evaluate(`document.querySelector('.security-devices .device button').click()`);
    await ready('app-action-confirmation dialog[open]');
    assert(await evaluate(`document.querySelector('app-action-confirmation h2').textContent==='Sign out this device?'`));
    await check('Device sign-out confirmation '+role+' '+width+'x'+height);checks++;
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
    await ready('body:not(:has(app-action-confirmation))');
    assert(await evaluate(`!!document.querySelector('app-account-security')&&location.pathname==='/dashboard'`));
    await evaluate(`document.querySelector('.security-devices > button').click()`);
    await ready('app-action-confirmation dialog[open]');
    assert(await evaluate(`document.querySelector('app-action-confirmation h2').textContent==='Sign out all devices?'`));
    await check('All devices sign-out confirmation '+role+' '+width+'x'+height);checks++;
    if(role==='owner'&&width===390)await screenshot('all-devices-signout-confirmation-'+width);
    await evaluate(`document.querySelector('app-action-confirmation .action-cancel').click()`);
    await ready('body:not(:has(app-action-confirmation))');
    assert(await evaluate(`document.querySelectorAll('app-account-security input').length===0`));
    await check('Security choices '+role+' '+width+'x'+height);checks++;
    if(role==='owner'&&width===390)await screenshot('account-security-choices-'+width);
    await openAction('password');
    await ready('#security-new-password');
    assert(await evaluate(`document.querySelectorAll('app-account-security input[type=password]').length===2`));
    await fill('#security-current-password','incorrect');await fill('#security-new-password','new fixture passphrase 6012');
    await evaluate(`document.querySelector('[aria-controls="security-current-password"]').click()`);
    await ready('#security-current-password[type="text"]');
    assert(await evaluate(`document.querySelector('#security-current-password').type==='text'&&document.querySelector('#security-new-password').type==='password'&&document.querySelector('#security-current-password').value==='incorrect'`));
    await evaluate(`document.querySelector('[aria-controls="security-new-password"]').click()`);
    await ready('#security-new-password[type="text"]');
    assert(await evaluate(`document.querySelector('#security-new-password').type==='text'&&document.activeElement===document.querySelector('#security-new-password')`));
    await evaluate(`document.querySelector('[aria-controls="security-current-password"]').click();document.querySelector('[aria-controls="security-new-password"]').click()`);
    await ready('#security-new-password[type="password"]');
    assert(await evaluate(`document.querySelectorAll('app-account-security input[type=password]').length===2`));
    await check('Password visibility controls '+role+' '+width+'x'+height);checks++;
    if(role==='owner'&&width===390)await screenshot('account-security-password-eyes-'+width);
    await evaluate(`document.querySelector('.security-action-form').requestSubmit()`);
    await ready('.security-field-error');
    assert(await evaluate(`location.pathname==='/dashboard'&&!document.querySelector('.security-setup-key')`));
    await check('Wrong password '+role+' '+width+'x'+height);checks++;
    await openAction('authenticator');
    await evaluate(`document.querySelector('app-account-security .security-choice').click()`);
    await ready('#identity-password[type="password"]');
    assert(await evaluate(`document.querySelectorAll('app-step-up input').length===1&&!document.querySelector('#security-new-password')`));
    await fill('#identity-password','incorrect');
    await evaluate(`document.querySelector('app-step-up .password-control button').click()`);
    await ready('#identity-password[type="text"]');
    await evaluate(`document.querySelector('app-step-up .password-control button').click();document.querySelector('app-step-up form').requestSubmit()`);
    await ready('.verification-error');
    assert(await evaluate(`!document.querySelector('.security-setup-key')&&!document.querySelector('#security-authenticator-code')`));
    await check('Authenticator password gate '+role+' '+width+'x'+height);checks++;
    await fill('#identity-password',password);
    await evaluate(`document.querySelector('app-step-up form').requestSubmit()`);
    await ready('#identity-code');
    assert(await evaluate(`!document.querySelector('.security-setup-key')`));
    await fill('#identity-code','123456');
    await evaluate(`document.querySelector('app-step-up form').requestSubmit()`);
    await ready('#security-authenticator-code');
    assert(await evaluate(`!document.querySelector('app-account-security input[type=password]')`));
    assert(await evaluate(`!!document.querySelector('.security-setup-control button[aria-label="Copy setup key"] svg')`));
    await check('Authenticator enrollment '+role+' '+width+'x'+height);checks++;
    if(role==='owner'&&width===390)await screenshot('account-security-enrollment-'+width);
    await fill('#security-authenticator-code','000000');
    await evaluate(`document.querySelector('.security-enrollment').requestSubmit()`);
    await ready('app-account-security .error');
    assert(await evaluate(`!!document.querySelector('.security-setup-key')&&location.pathname==='/dashboard'`));
    await fill('#security-authenticator-code','123456');
    await evaluate(`document.querySelector('.security-enrollment').requestSubmit()`);
    await ready('.security-recovery');
    assert(await evaluate(`document.querySelectorAll('app-account-security input').length===0`));
    await check('Recovery codes '+role+' '+width+'x'+height);checks++;
    await openAction('password');
    await ready('#security-new-password');
    await fill('#security-current-password',password);await fill('#security-new-password','new fixture passphrase 6012');
    await evaluate(`document.querySelector('.security-action-form').requestSubmit()`);
    await ready('#security-email-code');
    assert(await evaluate(`location.pathname==='/dashboard'&&!document.querySelector('app-account-security [autocomplete="current-password"]')&&document.querySelector('.security-resend').disabled`),'Requesting an email code must not change the password or sign out');
    if(role==='owner'&&width===390){
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
      await ready('body:not(:has(app-account-security))');
      assert(await evaluate(`!document.querySelector('app-account-security')`),'Escape should cancel the pending password change before closing');
      await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);await ready('.toolbar-account-action');

      await openAction('password');await ready('#security-new-password');
      await fill('#security-current-password',password);await fill('#security-new-password','new fixture passphrase 6012');
      await evaluate(`document.querySelector('.security-action-form').requestSubmit()`);await ready('#security-email-code');
      await screenshot('account-security-email-otp-'+width);
    }
    await check('Password email verification '+role+' '+width+'x'+height);checks++;
    await fill('#security-email-code','000000');await evaluate(`document.querySelector('.security-password-otp').requestSubmit()`);
    await ready('.security-password-otp .security-field-error');
    assert(await evaluate(`location.pathname==='/dashboard'&&!!document.querySelector('#security-email-code')`));
    await fill('#security-email-code','123456');await evaluate(`document.querySelector('.security-password-otp').requestSubmit()`);
    await ready('app-login');
    assert(await evaluate(`location.pathname==='/auth/login'`),'Successful password change must require sign-in again');
  }
  assert.equal(accepted.length,width===390?20:18);assert.equal(denied.length,12);
  console.log('PASS account security for all roles '+width+'x'+height);
  return checks;
}
module.exports={failure,response,run};

const assert=require('node:assert/strict');
let records=[];
function response(endpoint,request){
  if(endpoint==='/api/auth/sessions')return [{id:'privacy-device',current:true,user_agent:'Privacy test browser'}];
  if(endpoint==='/api/legal/acknowledgments'){
    if(request.method==='POST'){
      assert.deepEqual(JSON.parse(request.postData),{legal:require('../helpers/legal-fixture').acknowledgment()});
      records=['privacy_notice','terms_of_use'].map(document_kind=>({document_kind,document_version:'2026-11-13.1',acknowledged_at:'2026-11-13T00:00:00Z'}));
    }return records;
  }
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  let checks=0;setRole('guest','overview');
  await evaluate("localStorage.removeItem('bhms_user');sessionStorage.clear();localStorage.removeItem('bhms_token');");
  for(const route of ['/privacy','/terms']){
    await send('Page.navigate',{url:origin+route});await ready('app-legal-document h1');
    assert(await evaluate(`location.pathname===${JSON.stringify(route)}&&document.querySelector('h1').textContent===${JSON.stringify(route==='/privacy'?'Privacy Notice':'Terms of Use')}&&document.querySelector('.legal-content').textContent.includes('corelink.bhms@gmail.com')`));
    assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`));await check('Public '+route+' '+width);checks++;
    if(route==='/privacy')await screenshot('privacy-notice-'+width);
  }
  for(const role of ['tenant','owner']){
    await send('Page.navigate',{url:origin+'/auth/signup'});await ready('.role-option');
    await evaluate(`document.querySelectorAll('.role-option')[${role==='owner'?1:0}].click()`);await ready('app-legal-acknowledgment input');
    await evaluate(`(()=>{for(const [name,value] of [['fullName','Privacy Example'],['email','privacy@example.test'],['phoneNumber','09171234567'],['password','a valid unique passphrase 789']]){const el=document.querySelector('[name="'+name+'"]');el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
    assert(await evaluate(`document.querySelector('app-signup .primary').disabled&&[...document.querySelectorAll('app-legal-acknowledgment input')].every(el=>!el.checked)`));
    await evaluate("document.querySelectorAll('app-legal-acknowledgment input')[0].click()");assert(await evaluate("document.querySelector('app-signup .primary').disabled"));
    await evaluate("document.querySelectorAll('app-legal-acknowledgment input')[1].click()");await ready('app-signup .primary:not(:disabled)');
    assert(await evaluate(`document.querySelector('app-legal-acknowledgment a[href="/privacy"]').target==='_blank'`));
    await check('Signup legal choices '+role+' '+width);checks++;if(role==='tenant')await screenshot('privacy-signup-'+width);
  }
  for(const role of ['tenant','owner','admin']){
    records=[];setRole(role,'overview');const user={id:role==='admin'?99:role==='owner'?1:2,role,full_name:'Privacy '+role,email:role+'@example.test',owner_verification_status:'approved',email_verified_at:'2026-11-01T00:00:00Z'};
    await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});localStorage.setItem('bhms_token','privacy-fixture');`);
    await send('Page.navigate',{url:origin+'/dashboard'});await ready('[aria-label="Open account menu"]');await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);await ready('.toolbar-account-action');
    assert(await evaluate(`(()=>{const details=document.querySelector('.toolbar-legal:not(.toolbar-security)');return !details.open&&details.previousElementSibling.querySelector('summary').textContent.trim()==='Account security'&&details.querySelector('summary').textContent.trim()==='Privacy and terms';})()`));
    await evaluate(`document.querySelector('.toolbar-security summary').click()`);await ready('.toolbar-security[open]');
    await evaluate(`document.querySelector('.toolbar-legal:not(.toolbar-security) summary').focus()`);
    assert(await evaluate(`document.activeElement===document.querySelector('.toolbar-legal:not(.toolbar-security) summary')`));
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    await ready('.toolbar-legal:not(.toolbar-security)[open]');
    await ready('.toolbar-security:not([open])');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.toolbar-legal-options a')].map(a=>[a.textContent.trim(),a.getAttribute('href'),a.target,a.rel])`),[['Privacy Notice','/privacy','_blank','noopener'],['Terms of Use','/terms','_blank','noopener']]);
    await check('Profile privacy options '+role+' '+width);checks++;
    if(role==='tenant')await screenshot('privacy-profile-menu-'+width);
    await evaluate(`document.querySelector('.toolbar-legal:not(.toolbar-security) summary').click()`);assert(await evaluate(`!document.querySelector('.toolbar-legal:not(.toolbar-security)').open`));
    await evaluate(`document.querySelector('.toolbar-legal:not(.toolbar-security) summary').click()`);await ready('[data-acknowledgments]');await evaluate(`document.querySelector('[data-acknowledgments]').click()`);await ready('app-account-privacy input');
    assert(await evaluate(`[...document.querySelectorAll('app-account-privacy input')].every(el=>!el.checked)`));
    await evaluate(`document.querySelectorAll('app-account-privacy input').forEach(el=>el.click())`);await ready('app-account-privacy button:not(:disabled)');await evaluate(`document.querySelector('app-account-privacy button').click()`);await ready('app-account-privacy .privacy-saved');
    assert(await evaluate(`document.querySelector('app-account-privacy').textContent.includes('Terms of Use accepted')&&!document.querySelector('app-account-privacy input')`));
    await check('Account legal acknowledgment '+role+' '+width);checks++;
    if(role==='tenant')await screenshot('privacy-account-'+width);
    assert(await evaluate(`document.querySelector('app-account-privacy').textContent.includes('Version 2026-11-13.1')&&!document.querySelector('.toolbar-panel')`));
    await evaluate(`document.querySelector('[aria-label="Back to privacy and terms options"]').click()`);await ready('.toolbar-legal:not(.toolbar-security)[open]');
    assert(await evaluate(`document.activeElement===document.querySelector('[data-acknowledgments]')&&!document.querySelector('.acknowledgments-dialog')`));
  }
  return checks;
}
module.exports={run,response};

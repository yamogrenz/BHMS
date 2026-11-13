const assert = require('node:assert/strict');
let photo = '',
  uploads = [];
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZV0AAAAASUVORK5CYII=';
function response(endpoint, request, fixture) {
  if (endpoint === '/api/auth/signup')
    return { profileSetupToken: 'setup-' + JSON.parse(request.postData).role };
  if (
    ['/api/images', '/api/auth/registration-photo'].includes(endpoint) &&
    request.method === 'POST'
  ) {
    uploads.push({ endpoint, headers: request.headers });
    photo = fixture.photo;
    return { file_url: photo };
  }
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  let checks = 0;
  uploads = [];
  const select = async (selector) =>
    evaluate(
      `(()=>{const input=document.querySelector(${JSON.stringify(selector)}),data=new DataTransfer(),bytes=Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0));data.items.add(new File([bytes],'profile.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  for (const role of ['tenant', 'owner', 'admin']) {
    setRole(role, 'overview');
    const user = {
      id: role === 'owner' ? 7 : role === 'admin' ? 9 : 1,
      full_name: 'Profile ' + role,
      email: role + '@example.test',
      role,
    };
    await evaluate(
      `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))})`,
    );
    await send('Page.navigate', { url: origin + '/dashboard' });
    await ready('.toolbar-profile');
    await evaluate(`document.querySelector('.toolbar-profile').click()`);
    await ready('.toolbar-upload-photo');
    assert(
      await evaluate(
        `(()=>{const a=document.querySelector('.toolbar-upload-photo').getBoundingClientRect(),b=document.querySelector('.toolbar-signout').getBoundingClientRect();return Math.abs(a.top-b.top)<1&&a.right<=b.left;})()`,
      ),
      'Upload photo must sit beside Sign out',
    );
    await evaluate(`document.querySelector('.toolbar-upload-photo').click()`);
    await ready('.profile-photo-dialog[open]');
    assert(await evaluate(`document.querySelector('.profile-photo-dialog').matches(':modal')`));
    assert(await evaluate(`document.querySelector('.photo-save').disabled`));
    await check('Profile photo dialog ' + role + ' ' + width);
    const bounds = await evaluate(
      `(()=>{const r=document.querySelector('.profile-photo-dialog').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}})()`,
    );
    assert(
      bounds.left >= -1 &&
        bounds.right <= width + 1 &&
        bounds.top >= -1 &&
        bounds.bottom <= height + 1,
      'Photo dialog must fit the viewport',
    );
    await select('.profile-photo-dialog input[type=file]');
    await ready('.photo-remove');
    await evaluate(`document.querySelector('.photo-remove').click()`);
    assert(await evaluate(`document.querySelector('.photo-save').disabled`));
    await select('.profile-photo-dialog input[type=file]');
    await ready('.photo-remove');
    if (role === 'tenant') await screenshot('profile-photo-dialog-' + width + 'x' + height);
    await evaluate(`document.querySelector('.photo-save').click()`);
    await ready('.profile-photo-notice');
    assert.equal(await evaluate(`!!document.querySelector('.profile-photo-dialog')`), false);
    assert(
      await evaluate(
        `!!document.querySelector('.toolbar-profile img') && !!JSON.parse(localStorage.getItem('bhms_user')).profile_image`,
      ),
      'Saved profile photo must update the avatar and saved session immediately',
    );
    await evaluate(
      `document.querySelector('.toolbar-profile').click();document.querySelector('.toolbar-upload-photo')?.click()`,
    );
    if (!(await evaluate(`!!document.querySelector('.profile-photo-dialog')`))) {
      await ready('.toolbar-upload-photo');
      await evaluate(`document.querySelector('.toolbar-upload-photo').click()`);
    }
    await ready('.profile-photo-dialog[open]');
    await evaluate(`document.querySelector('.photo-close').click()`);
    assert.equal(await evaluate(`!!document.querySelector('.profile-photo-dialog')`), false);
    checks += 3;
  }
  for (const role of ['tenant', 'owner']) {
    await evaluate(`localStorage.clear()`);
    setRole(role, 'signup');
    await send('Page.navigate', { url: origin + '/auth/signup' });
    await ready('.role-option');
    await evaluate(
      `document.querySelectorAll('.role-option')[${role === 'owner' ? 1 : 0}].click()`,
    );
    await ready('app-signup [name=fullName]');
    await evaluate(
      `(()=>{for(const [name,value] of Object.entries({fullName:'Photo registration',email:'photo@example.test',phoneNumber:'09171234567',password:'profile-password'})){const field=document.querySelector('app-signup [name='+name+']');field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}})()`,
    );
    await evaluate(`document.querySelector('app-signup .primary').click()`);
    if (role === 'owner') {
      await ready('[name=governmentId]');
      await select('[name=governmentId]');
      await select('[name=businessDocuments]');
      await ready('.verification-step');
      await evaluate(`document.querySelector('app-signup .primary').click()`);
    }
    await ready('app-signup app-profile-photo-editor');
    await check('Optional registration photo ' + role + ' ' + width);
    assert(
      await evaluate(
        `[...document.querySelectorAll('app-profile-photo-editor button')].some(button=>button.textContent.includes('Skip for now'))`,
      ),
    );
    if (role === 'tenant') {
      await select('app-profile-photo-editor input[type=file]');
      await ready('.photo-remove');
      await screenshot('registration-photo-' + width + 'x' + height);
      await evaluate(`document.querySelector('.photo-save').click()`);
    } else
      await evaluate(
        `[...document.querySelectorAll('app-profile-photo-editor button')].find(button=>button.textContent.includes('Skip for now')).click()`,
      );
    await ready('app-login');
    assert.equal(
      await evaluate(`localStorage.getItem('bhms_token')`),
      null,
      'Registration photo setup must not sign in an unapproved account',
    );
    checks += 2;
  }
  assert.equal(uploads.filter((row) => row.endpoint === '/api/images').length, 3);
  assert.equal(uploads.filter((row) => row.endpoint === '/api/auth/registration-photo').length, 1);
  console.log(
    'PASS ' +
      width +
      'x' +
      height +
      ': optional registration photos, all account menus, save, skip and cancel',
  );
  return checks;
}
module.exports = { response, run };

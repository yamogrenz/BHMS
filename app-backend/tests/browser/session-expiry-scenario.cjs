const assert = require('node:assert/strict');

async function run({ send, evaluate, ready, check, origin, width, height, setRole, setMode }) {
  let checks = 0;
  async function start(role, page, lifetime = null) {
    setRole(role);
    const user = { id: role === 'admin' ? 99 : role === 'owner' ? 1 : 2, role, full_name: 'Session test', email: 'session@example.test' };
    await evaluate(`localStorage.setItem('bhms_user', ${JSON.stringify(JSON.stringify(user))});
      localStorage.setItem('bhms_token', ${lifetime === null ? "'session-test'" : "'h.'+btoa(JSON.stringify({exp:Date.now()/1000+" + lifetime + "})).replace(/=/g,'')+'.s'"});`);
    await send('Page.navigate', { url: origin + page });
  }
  async function login(label) {
    await ready('app-login');
    assert(await evaluate(`location.pathname==='/auth/login' && !localStorage.getItem('bhms_token') && !localStorage.getItem('bhms_user')`), label + ': login must clear the expired credentials');
    await check(`${label} ${width}x${height}`);
    checks++;
  }
  for (const role of ['tenant', 'owner', 'admin']) {
    setMode('normal');
    await start(role, '/dashboard', -1);
    await login(role + ' restored expired token');

    setMode('unauthorized');
    await start(role, '/dashboard');
    await login(role + ' rejected token');

    setMode('forbidden');
    await start(role, '/dashboard');
    await ready('app-dashboard');
    assert(await evaluate(`location.pathname==='/dashboard' && localStorage.getItem('bhms_token')==='session-test'`), 'A permission error must not sign out ' + role);
    checks++;

    setMode('normal');
    await start(role, '/dashboard', 2.5);
    await ready('app-dashboard');
    await login(role + ' idle expiration');
  }
  setMode('unauthorized');
  await start('tenant', '/browse');
  await login('tenant browsing rejected token');
  setMode('normal');
  await start('tenant', '/browse', 2.5);
  await ready('app-tenant-browse');
  await login('tenant browsing idle expiration');
  console.log(`PASS ${width}x${height}: all roles redirect on expiry; permission errors preserve sessions; tenant browsing covered`);
  return checks;
}
module.exports = { run };

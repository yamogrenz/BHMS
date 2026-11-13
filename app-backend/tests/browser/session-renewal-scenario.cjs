// Built production UI with synthetic sessions. No real accounts or credentials.
const assert = require('node:assert/strict');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run({
  send,
  evaluate,
  ready,
  check,
  screenshot,
  origin,
  width,
  height,
  setRole,
  setMode,
}) {
  let checks = 0;
  async function until(expression, label) {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(expression)) return;
      await wait(50);
    }
    throw Error(label + ': ' + (await evaluate('document.body.innerText.slice(-600)')));
  }
  async function start(role, config = {}) {
    setRole(role);
    setMode('normal');
    const user = {
      id: role === 'admin' ? 99 : role === 'owner' ? 1 : 2,
      role,
      full_name: 'Session test',
      email: 'session@example.test',
    };
    await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});
      localStorage.setItem('session_ux_fixture',${JSON.stringify(JSON.stringify({ idle: 150, absolute: 14400, lifetime: 900, ...config }))});`);
    await send('Page.navigate', { url: origin + '/dashboard?tab=overview' });
    await ready('app-dashboard');
  }
  for (const role of ['tenant', 'owner', 'admin']) {
    await start(role);
    await evaluate(
      `(()=>{const dialog=document.createElement('dialog');dialog.id='session-draft-test';dialog.innerHTML='<label>Unsaved draft<input value="Keep this draft"></label>';document.body.append(dialog);dialog.showModal();})()`,
    );
    await evaluate('window.__clockShift=31000');
    await ready('.session-dialog');
    const bounds = await evaluate(
      `(()=>{const el=document.querySelector('.session-dialog'),r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:el.scrollWidth,width:el.clientWidth,buttons:[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height)};})()`,
    );
    assert(
      bounds.left >= 0 &&
        bounds.right <= width + 1 &&
        bounds.top >= 0 &&
        bounds.bottom <= height + 1,
      'Warning must fit viewport',
    );
    assert(
      bounds.scroll <= bounds.width + 1 && bounds.buttons.every((h) => h >= 44),
      'Readable warning and touch targets: ' + JSON.stringify(bounds),
    );
    assert(
      await evaluate(
        `document.querySelector('dialog.session-shade').matches(':modal') && (()=>{const b=document.querySelector('.session-primary'),r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;})()`,
      ),
      'Warning must be usable above an already open editor',
    );
    checks++;
    await check('Session warning ' + role);
    checks++;
    if (role === 'tenant') await screenshot(`session-warning-${width}x${height}`);
    await evaluate(`document.querySelector('.session-primary').click()`);
    await until(
      `!document.querySelector('.session-dialog') && window.__sessionUx.activities===1`,
      'Stay signed in',
    );
    assert(
      await evaluate(`location.pathname==='/dashboard'`),
      'Stay signed in must preserve the current page',
    );
    checks++;
    assert(
      await evaluate(
        `document.querySelector('#session-draft-test').open && document.querySelector('#session-draft-test input').value==='Keep this draft'`,
      ),
      'Continue must preserve the underlying editor and draft',
    );
    checks++;

    await start(role, { idle: 1800, lifetime: 61 });
    await until(`window.__sessionUx.renewals>=2`, 'Silent renewal');
    assert(
      await evaluate(
        `location.pathname==='/dashboard' && !document.querySelector('.session-dialog') && !window.__sessionUx.activities`,
      ),
      'Token renewal must not count as interaction',
    );
    checks++;

    await start(role);
    await evaluate('window.__clockShift=151000');
    await ready('app-login');
    await until(`window.__sessionUx.closed===true`, 'Server expiry');
    await send('Page.reload');
    await ready('app-login');
    assert(
      await evaluate(`!localStorage.getItem('bhms_token') && !localStorage.getItem('bhms_user')`),
      'Reload must not revive an expired session',
    );
    checks++;

    await start(role, { idle: 1800, absolute: 150 });
    await evaluate('window.__clockShift=31000');
    await ready('.session-dialog');
    assert(
      await evaluate(
        `!document.querySelector('.session-primary') && document.querySelector('.session-dialog').textContent.includes('security time limit')`,
      ),
      'Absolute limit cannot be extended',
    );
    await evaluate('window.__clockShift=151000');
    await ready('app-login');
    checks++;
  }
  await evaluate(`localStorage.removeItem('session_ux_fixture')`);
  console.log(
    `PASS session UX ${width}x${height}: all roles, silent renewal, warning, continuation, idle/absolute expiry, reload`,
  );
  return checks;
}
module.exports = { run };

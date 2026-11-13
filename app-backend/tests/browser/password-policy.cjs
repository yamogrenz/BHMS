// Real built UI, local mocked APIs. No credentials, accounts, emails or breach lookups are sent externally.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http'),
  { spawn } = require('node:child_process');
const assets = path.resolve(__dirname, '../../../app-ui/dist/app-ui/browser'),
  artifacts = path.resolve(__dirname, '../../artifacts/responsive');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let sent = [];
function response(req) {
  const p = new URL(req.url).pathname,
    b = JSON.parse(req.postData || '{}');
  if (req.method === 'POST') sent.push({ path: p, body: b });
  if (p.endsWith('/forgot-password'))
    return { challenge: 'c'.repeat(43), message: 'Check your email.' };
  if (p.endsWith('/verify-reset-code'))
    return { token: 'r'.repeat(43), message: 'Email verified.' };
  if (p.endsWith('/reset-password')) return { message: 'Your password has been changed.' };
  if (p.endsWith('/tenant-invitations/preview'))
    return {
      email: 'invite@example.test',
      leases: [
        {
          id: 1,
          room_number: '101',
          boarding_house_name: 'Example Property',
          start_date: '2026-11-01',
          end_date: null,
          monthly_rate: 1500,
          deposit_months: 0,
        },
      ],
      expires_at: '2099-01-01',
    };
  if (p.endsWith('/tenant-invitations/claim'))
    return {
      user: { id: 7, role: 'tenant', email: 'invite@example.test' },
      accessToken: 'fixture-token',
    };
  if (p.endsWith('/signup'))
    return {
      user: { id: 7, role: 'tenant' },
      accessToken: 'fixture-token',
      profileSetupToken: 'photo-token',
    };
  return [];
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = http.createServer((req, res) => {
    const target = path.resolve(assets, '.' + new URL(req.url, 'http://local').pathname);
    const file =
      target.startsWith(assets + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()
        ? target
        : path.join(assets, 'index.html');
    res.setHeader(
      'Content-Type',
      {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.svg': 'image/svg+xml',
      }[path.extname(file)] || 'application/octet-stream',
    );
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const browser = spawn(
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'kalirent-support-'))}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let socket;
  let count = 0;
  try {
    let targets;
    for (let i = 0; i < 100; i++) {
      try {
        targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        if (targets.length) break;
      } catch {}
      await wait(100);
    }
    assert(targets?.length, 'Browser did not start');
    socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => {
      socket.addEventListener('open', r, { once: true });
      socket.addEventListener('error', j, { once: true });
    });
    let sequence = 0;
    const pending = new Map(),
      errors = [];
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => reject(Error('Timeout ' + method)), 12000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const p = pending.get(data.id);
        if (p) {
          clearTimeout(p.timer);
          pending.delete(data.id);
          data.error ? p.reject(Error(data.error.message)) : p.resolve(data.result);
        }
      } else if (data.method === 'Fetch.requestPaused') {
        const { requestId, request } = data.params;
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, OPTIONS' },
          ],
          body: Buffer.from(
            JSON.stringify(request.method === 'OPTIONS' ? {} : response(request)),
          ).toString('base64'),
        }).catch((e) => errors.push(e.message));
      } else if (data.method === 'Runtime.exceptionThrown')
        errors.push(
          data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text,
        );
    });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    async function ready(selector) {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) return;
        await wait(70);
      }
      throw Error(
        'Missing ' +
          selector +
          ' ' +
          (await evaluate('document.body.innerText.slice(0,800)')) +
          ' ' +
          errors.join('\n'),
      );
    }
    async function check(label) {
      const result = await evaluate(
        `(()=>{const visible=[...document.querySelectorAll('dialog[open]')];return {overflow:document.documentElement.scrollWidth>innerWidth+1,dialogs:visible.map(d=>{const r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:d.scrollWidth,width:d.clientWidth,height:innerHeight};})};})()`,
      );
      assert(!result.overflow, label + ' page overflow');
      for (const d of result.dialogs)
        assert(
          d.left >= 0 &&
            d.right <= (await evaluate('innerWidth')) + 1 &&
            d.top >= 0 &&
            d.bottom <= d.height + 1 &&
            d.scroll <= d.width + 1,
          label + ' dialog overflow ' + JSON.stringify(d),
        );
      count++;
    }
    async function input(selector, value) {
      await evaluate(
        `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
      await wait(70);
    }
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }] });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: origin });
    await ready('app-root');

    async function click(selector) {
      await ready(selector);
      await evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
      await wait(90);
    }
    async function visibleText(selector, text) {
      for (let i = 0; i < 70; i++) {
        if (
          await evaluate(
            'document.querySelector(' +
              JSON.stringify(selector) +
              ')?.textContent.includes(' +
              JSON.stringify(text) +
              ')',
          )
        )
          return;
        await wait(80);
      }
      throw Error('Missing text ' + text + ' ' + (await evaluate('document.body.innerText')));
    }
    async function shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artifacts, name + '.png'), Buffer.from(r.data, 'base64'));
    }
    const phrase = 'cobalt-heron-glacier-velvet-orbit-7193';
    for (const [width, height] of [
      [1920, 900],
      [1366, 768],
      [768, 1024],
      [390, 844],
      [320, 740],
      [844, 390],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      for (const role of ['tenant', 'owner']) {
        await evaluate('localStorage.clear()');
        await send('Page.navigate', { url: origin + '/auth/signup' });
        await ready('.role-option');
        await evaluate(
          'document.querySelectorAll(".role-option")[' + (role === 'owner' ? 1 : 0) + '].click()',
        );
        await ready('[name=fullName]');
        await input('[name=fullName]', 'Jamie Example');
        await input('[name=email]', 'jamie@example.test');
        await input('[name=phoneNumber]', '09171234567');
        await input('[name=password]', '🦋'.repeat(14));
        assert.equal(
          await evaluate('document.querySelector("app-signup .primary.wide").disabled'),
          true,
        );
        await input('[name=password]', phrase);
        await visibleText('.strength-label', 'Strong');
        assert.equal(
          await evaluate('document.querySelector("[name=password]").getAttribute("autocomplete")'),
          'new-password',
        );
        assert.equal(
          await evaluate('document.querySelector("app-signup .primary.wide").disabled'),
          false,
        );
        await click('.password-toggle');
        assert.equal(await evaluate('document.querySelector("[name=password]").type'), 'text');
        await click('.password-toggle');
        await check('signup ' + role + ' ' + width);
        const geometry = await evaluate(
          '(()=>{const d=document.querySelector("app-signup"),r=d.getBoundingClientRect();return {bottom:r.bottom,height:innerHeight,scroll:document.documentElement.scrollHeight};})()',
        );
        if (height >= 740)
          assert(
            geometry.bottom <= height + 1,
            'Signup form clipped ' + role + ' ' + width + ' ' + JSON.stringify(geometry),
          );
        if ([390, 1366].includes(width)) await shot('password-' + role + '-' + width);
        if (role === 'tenant') {
          await click('app-signup .primary.wide');
          await ready('app-profile-photo-editor');
          assert.equal(sent.at(-1).body.password, phrase);
        }
      }
      await evaluate('localStorage.clear()');
      await send('Page.navigate', { url: origin + '/auth/forgot-password' });
      await ready('app-password-recovery [name=email]');
      await input('[name=email]', 'jamie@example.test');
      await click('app-password-recovery button[type=submit]');
      await ready('[name=code]');
      await input('[name=code]', '012345');
      await click('app-password-recovery button[type=submit]');
      await ready('[name=password]');
      await input('[name=password]', phrase);
      await input('[name=confirm]', phrase);
      await visibleText('.strength-label', 'Strong');
      await click('.recovery-password-toggle');
      assert.equal(await evaluate('document.querySelector("[name=confirm]").type'), 'text');
      await check('reset ' + width);
      if (width === 390) await shot('password-reset-' + width);
      await click('app-password-recovery button[type=submit]');
      await visibleText('app-password-recovery h2', 'Password updated');
      await send('Page.navigate', { url: origin + '/auth/claim#invitation=' + 'i'.repeat(43) });
      await ready('#invitation-password');
      await input('[name=fullName]', 'Jamie Example');
      await input('[name=phoneNumber]', '09171234567');
      await input('[name=password]', phrase);
      await visibleText('.strength-label', 'Strong');
      await check('invitation ' + width);
      console.log('PASS signup tenant/owner, reset and invitation ' + width + 'x' + height);
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS ' +
        count +
        ' password form responsive checks; consistent Unicode limits, local strength estimates, visibility, autofill and submission.',
    );
  } finally {
    socket?.close();
    browser.kill();
    await new Promise((r) => server.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

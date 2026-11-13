// Built UI with an isolated mocked API; no real accounts, documents or mail.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http'),
  { spawn } = require('node:child_process');
const assets = path.resolve(__dirname, '../../../app-ui/dist/app-ui/browser'),
  artifacts = path.resolve(__dirname, '../../artifacts/responsive');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhV8AAAAASUVORK5CYII=';
const now = new Date().toISOString();
let user,
  row,
  viewer,
  codeSends = 0,
  saves = 0,
  reviews = 0;
function reset(verified = false, status = 'draft') {
  user = {
    id: 17,
    role: 'owner',
    full_name: 'Jamie Owner',
    email: 'jamie@example.test',
    phone_number: '09123456789',
    is_active: true,
    owner_verification_status: status === 'approved' ? 'approved' : 'pending',
    owner_onboarding_required: true,
    owner_application_status: status,
    email_verified_at: verified ? now : null,
  };
  row = {
    user,
    status,
    version: 1,
    reason: status === 'changes_requested' ? 'Please upload a clearer government ID photo.' : '',
    applicantType: 'owner',
    documents:
      status === 'draft'
        ? []
        : [{ id: 1, kind: 'government_id', url: '/api/auth/owner-onboarding/documents/1' }],
    history:
      status === 'draft' ? [] : [{ status, reason: 'Application reviewed.', created_at: now }],
  };
}
function response(req) {
  if (new URL(req.url).pathname === '/api/auth/owner-onboarding/profile-photo' && req.method === 'POST') {
    user.profile_image = '/uploads/profile/onboarding-saved.webp';
    return { file_url: user.profile_image };
  }
  const p = new URL(req.url).pathname,
    b = JSON.parse(req.postData || '{}');
  if (p === '/api/auth/owner-onboarding/register')
    return {
      user,
      accessToken: 'onboarding-browser-test',
      permissions: [],
      next: '/owner-onboarding',
    };
  if (p === '/api/users')
    return [
      { ...row.user, owner_application_version: row.version, created_at: now, document_count: 1 },
    ];
  if (p === '/api/users/17')
    return {
      ...row.user,
      owner_application_version: row.version,
      onboarding_profile: { applicantType: row.applicantType },
      application_documents: row.documents,
      application_history: row.history,
      business_documents: [],
    };
  if (p === '/api/users/owner-verifications/application/17') {
    reviews++;
    row.status = b.status;
    row.user.owner_application_status = b.status;
    return {
      ...row.user,
      owner_application_version: row.version + 1,
      owner_review_reason: b.reason,
    };
  }
  if (p === '/api/auth/owner-onboarding/email/request') {
    codeSends++;
    return { challenge: 'example-challenge', retryAfter: 60 };
  }
  if (p === '/api/auth/owner-onboarding/email/verify') {
    user.email_verified_at = now;
    return { message: 'Email verified.' };
  }
  if (p === '/api/auth/owner-onboarding' && req.method === 'PUT') {
    saves++;
    row.applicantType = b.applicantType;
    for (const [kind, value] of Object.entries(b.documents || {})) {
      row.documents = row.documents.filter((d) => d.kind !== kind);
      if (value)
        row.documents.push({
          id: kind === 'government_id' ? 1 : 2,
          kind,
          url: '/api/auth/owner-onboarding/documents/' + (kind === 'government_id' ? 1 : 2),
        });
    }
    row.version++;
    if (b.submit) {
      row.status = 'pending';
      user.owner_application_status = 'pending';
      row.submittedAt = now;
    }
    return { message: b.submit ? 'Application submitted.' : 'Draft saved.', version: row.version };
  }
  if (p === '/api/auth/owner-onboarding') return row;
  if (p === '/api/auth/me') return { user: viewer || user, permissions: [] };
  if (p.includes('/permissions')) return [];
  if (p.includes('/revision')) return {};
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
        if (new URL(request.url).pathname.startsWith('/uploads/profile/')) {
          // Match pending-owner behavior: public photos load without a private API request.
          const authorized = Object.keys(request.headers).some(name => name.toLowerCase() === 'authorization');
          send('Fetch.fulfillRequest', {
            requestId, responseCode: authorized ? 403 : 200,
            responseHeaders: [{ name: 'Content-Type', value: 'image/png' }, { name: 'Access-Control-Allow-Origin', value: '*' }],
            body: authorized ? '' : png.split(',')[1],
          }).catch(e => errors.push(e.message));
          return;
        }
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            {
              name: 'Content-Type',
              value: request.url.includes('/documents/') ? 'image/png' : 'application/json',
            },
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, OPTIONS' },
          ],
          body: Buffer.from(
            request.url.includes('/documents/')
              ? Buffer.from(png.split(',')[1], 'base64')
              : JSON.stringify(request.method === 'OPTIONS' ? {} : response(request)),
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
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }, { urlPattern: '*://*/uploads/profile/*' }] });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: origin });
    await ready('app-root');

    async function click(selector) {
      await ready(selector);
      await evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
      await wait(90);
    }
    async function textButton(label) {
      await evaluate(
        '(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===' +
          JSON.stringify(label) +
          ');if(!b)throw Error("Missing button");b.click();})()',
      );
      await wait(90);
    }
    async function navigate(width, verified = false, status = 'draft') {
      reset(verified, status);
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: width < 500 ? 740 : 900,
        deviceScaleFactor: 1,
        mobile: width < 500,
      });
      await evaluate(
        'localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","onboarding-browser-test");localStorage.setItem("bhms_user",' +
          JSON.stringify(JSON.stringify(user)) +
          ');',
      );
      await send('Page.navigate', { url: origin + '/owner-onboarding' });
      await ready('.application-grid');
      await wait(100);
    }
    async function upload(index = 0) {
      await evaluate(
        '(()=>{const input=document.querySelectorAll("app-owner-document input[type=file]")[' +
          index +
          '];const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(' +
          JSON.stringify(png.split(',')[1]) +
          '),c=>c.charCodeAt(0))],"identity.png",{type:"image/png"}));input.files=data.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()',
      );
      await ready('app-owner-document .preview');
    }
    if (process.argv.includes('--profile-photos')) {
      for (const width of [1440, 390, 320]) {
        await navigate(width, true);
        await evaluate(`(()=>{const input=document.querySelector('app-profile-photo-editor input[type=file]');const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(png.split(',')[1])}),c=>c.charCodeAt(0))],'profile.png',{type:'image/png'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await click('app-profile-photo-editor .photo-save');
        await ready('.photo-summary img');
        for (let attempt=0; attempt<60; attempt++) {
          if (await evaluate('(()=>{const i=document.querySelector(".photo-summary img");return !!i&&i.complete&&i.naturalWidth>0;})()')) break;
          await wait(50);
        }
        assert(await evaluate('document.querySelector(".photo-summary img").naturalWidth>0'), 'New saved photo hidden at '+width);
        await check('saved photo '+width);
        await click('.photo-summary > div button');
        await ready('app-profile-photo-editor .photo-preview img');
        assert(await evaluate('document.querySelector("app-profile-photo-editor .photo-preview img").getAttribute("src").includes("/uploads/profile/")'));
        await send('Page.reload');
        await ready('app-profile-photo-editor .photo-preview img');
        await wait(150);
        assert(await evaluate('document.querySelector("app-profile-photo-editor .photo-preview img").naturalWidth>0'), 'Saved photo hidden after reload at '+width);
        await check('reloaded photo '+width);
        console.log('PASS pending owner upload, saved preview, change photo and reload at '+width);
      }
      assert.deepEqual(errors, []);
      return;
    }
    for (const width of [1440, 1024, 768, 390, 320]) {
      await navigate(width);
      await check('email ' + width);
      await textButton('Send verification code');
      await ready('input[name=code]');
      await input('input[name=code]', '123456');
      await textButton('Verify email');
      await ready('.identity');
      assert(
        await evaluate(
          'document.querySelector(".verified").textContent.includes("Email verified")',
        ),
      );
      assert.equal(
        await evaluate('document.querySelector(".form-actions .primary").disabled'),
        true,
      );
      await input('.identity>label select', 'manager');
      await ready('app-owner-document:nth-child(2)');
      await upload(0);
      await check('manager documents ' + width);
      await click('app-owner-document .preview');
      await ready('app-owner-document dialog[open]');
      await check('document viewer ' + width);
      await click('app-owner-document .x');
      await click('app-owner-document footer button:last-child');
      assert.equal(
        await evaluate('document.querySelectorAll("app-owner-document .preview").length'),
        0,
      );
      await upload(0);
      await upload(1);
      await textButton('Discard changes');
      await ready('.editor-confirmation[open]');
      await check('discard ' + width);
      await click('.editor-keep-editing');
      await textButton('Save draft');
      await ready('app-owner-document .preview img[src^="blob:"]');
      assert.equal(
        await evaluate(
          '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Save draft").disabled',
        ),
        true,
      );
      await click('.check input');
      await textButton('Submit for review');
      await ready('.editor-confirmation[open]');
      await check('submit ' + width);
      await click('.editor-confirm-action');
      await ready('.status[data-status=pending]');
      assert.equal(await evaluate('document.querySelectorAll(".form-actions").length'), 0);
      await check('pending ' + width);
      await navigate(width, true, 'changes_requested');
      await ready('.feedback');
      await check('feedback ' + width);
      await click('app-owner-document .preview');
      await ready('app-owner-document dialog[open]');
      await check('saved private document ' + width);
      await click('app-owner-document .x');
      await navigate(width, true, 'approved');
      await ready('.approved');
      await check('approved ' + width);
      await send('Page.captureScreenshot', { format: 'png' }).then((r) =>
        fs.writeFileSync(
          path.join(artifacts, 'owner-onboarding-' + width + '.png'),
          Buffer.from(r.data, 'base64'),
        ),
      );
      console.log('PASS owner onboarding ' + width);
    }
    for (const width of [1440, 390, 320]) {
      await navigate(width, true, 'pending');
      viewer = {
        id: 100,
        role: 'admin',
        full_name: 'Support Administrator',
        email: 'admin@example.test',
      };
      await evaluate(
        'localStorage.setItem("bhms_user",' + JSON.stringify(JSON.stringify(viewer)) + ');',
      );
      await send('Page.navigate', { url: origin + '/dashboard?tab=users' });
      await ready('.users-identity');
      await click(width > 700 ? '.users-desktop-table tbody tr' : '.users-mobile-identity');
      await ready('app-owner-application-review .docs .preview');
      await check('admin review ' + width);
      const bounds = await evaluate(
        '(()=>{const d=document.querySelector(".account-review"),r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,overflow:d.scrollWidth>d.clientWidth+1};})()',
      );
      assert(
        bounds.left >= 0 &&
          bounds.right <= bounds.width + 1 &&
          bounds.top >= 0 &&
          bounds.bottom <= bounds.height + 1 &&
          !bounds.overflow,
        'Admin review overflow ' + JSON.stringify(bounds),
      );
      await click('app-owner-application-review .preview');
      await ready('app-owner-document dialog[open]');
      await check('admin private viewer ' + width);
      await click('app-owner-document .x');
      await input('app-owner-application-review select', 'changes_requested');
      assert.equal(
        await evaluate(
          'document.querySelector("app-owner-application-review form button").disabled',
        ),
        true,
      );
      await input('app-owner-application-review textarea', 'Please upload a clearer ID photo.');
      await click('app-owner-application-review form button');
      await wait(100);
      assert.equal(row.status, 'changes_requested');
      viewer = null;
      console.log('PASS admin review ' + width);
    }
    for (const width of [1440, 320]) {
      reset();
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: width === 320 ? 740 : 900,
        deviceScaleFactor: 1,
        mobile: width === 320,
      });
      await evaluate('localStorage.clear()');
      await send('Page.navigate', { url: origin + '/auth/signup' });
      await click('.role-option:nth-child(2)');
      await input('[name=fullName]', 'Jamie Owner');
      await input('[name=email]', 'jamie@example.test');
      await input('[name=phoneNumber]', '09123456789');
      await input('[name=password]', 'a-strong-owner-password');
      await check('short registration ' + width);
      await click('app-signup .primary.wide');
      await ready('.application-grid');
      console.log('PASS short registration ' + width);
    }
    assert.equal(codeSends, 5);
    assert.equal(saves, 10);
    assert.equal(reviews, 3);
    assert.deepEqual(errors, []);
    console.log(
      'PASS ' +
        count +
        ' responsive checks; OTP, uploads/removal, private previews, draft/discard, submission, feedback and approval.',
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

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
const browserSessionFixture = require('./browser-session-fixture.cjs');
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhV8AAAAASUVORK5CYII=';
const now = new Date().toISOString();
let submitted;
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
const permit = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="640"><rect width="240" height="640" fill="#f6f0df"/><text x="20" y="80" font-size="22">Mayor’s Permit</text><path d="M20 120h200M20 150h200M20 180h200M20 210h200" stroke="#647767"/></svg>').toString('base64');
const properties=Array.from({length:18},(_,i)=>({id:i+1,name:'Boarding House '+(i+1),status:i%3===0?'pending':'approved',barangay:'Estancia',address_line:'12 Sample Street',municipality:'Kalibo',province:'Aklan',owner_name:'Sample Owner '+(i+1),owner_email:'owner'+i+'@example.test',room_count:5,available_room_count:3,pending_booking_count:2,property_images:[png,'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC'],permit_images:[],rules:'Quiet hours after 10 PM. No smoking.'}));
function adminProperty(property,index){return {...property,permit_workflow_enabled:true,permit_status:['needs_verification','valid','expired','needs_verification'][index%4],permit_renewal_pending:index%4===3};}
const accounts=Array.from({length:18},(_,i)=>({id:i+1,public_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),full_name:i===0?'Jamie Tenant':i===1?'Alex Pending Owner':i===2?'Morgan Verified Owner':i===3?'Inactive Tenant':i===4?'Casey Administrator':'Sample Account '+(i+1),email:'account'+(i+1)+'@example.test',role:i===1||i===2?'owner':i===4?'admin':'tenant',is_active:i!==3,owner_verification_status:i===1?'pending':'approved',owner_onboarding_required:i===2,owner_application_status:i===2?'approved':undefined,phone_number:i===1?'09123456789':undefined,created_at:'2026-10-01T04:30:00Z',government_id_image:i===1?png:undefined,business_documents:i===1?[png]:[],application_documents:[],email_verified_at:now}));
function response(req){const p=new URL(req.url).pathname;if(p==='/api/auth/me')return {user,permissions:[]};if(p==='/api/users')return accounts;const m=p.match(/^\/api\/users\/([^/]+)$/);if(m)return accounts.find(a=>String(a.id)===m[1]||a.public_id===m[1])||{};return [];}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = http.createServer((req, res) => {
    if(new URL(req.url,'http://local').pathname==='/__browser_fixture__'){
      res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><body>Browser fixture</body></html>');return;
    }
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
        if(browserSessionFixture.bootstrap(request,requestId,send,origin,error=>errors.push(error.message)))return;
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
            { name: 'Access-Control-Allow-Origin', value: origin },
            { name: 'Access-Control-Allow-Credentials', value: 'true' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-KALIrent-Session, X-Profile-Setup-Token' },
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
    await send('Page.addScriptToEvaluateOnNewDocument', { source: browserSessionFixture.source });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }, { urlPattern: '*://*/uploads/profile/*' }] });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: origin + '/__browser_fixture__' });
    await ready('body');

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



    async function screenshot(name){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,name+'.png'),Buffer.from(shot.data,'base64'));}
    async function dialogBounds(){return evaluate('(()=>{const c=document.querySelector(".account-review"),r=c.getBoundingClientRect(),h=c.querySelector(".account-details-header").getBoundingClientRect(),b=c.querySelector(".account-details-body").getBoundingClientRect(),f=c.querySelector(".account-details-footer").getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&c.scrollWidth<=c.clientWidth+1&&b.top>=h.bottom-1&&b.bottom<=f.top+1;})()');}
    for(const [width,height] of [[1440,900],[1024,740],[768,900],[390,740],[320,640],[844,390]]){
      reset(true,'approved');user={...user,id:99,role:'admin',owner_onboarding_required:false};
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      await evaluate('localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","users-view-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(user))+');');
      await send('Page.navigate',{url:origin+'/dashboard?tab=users'});await ready('.users-desktop-table tbody tr');
      await check('users directory '+width);
      const mobile=width<=850,record=mobile?'.users-mobile-card':'.users-desktop-table tbody tr',identity=mobile?'.users-mobile-identity':'.users-identity';
      assert.equal(await evaluate('document.querySelectorAll('+JSON.stringify(record)+').length'),18);
      assert(await evaluate('(()=>{const c=document.querySelector(".users-records");return c.clientHeight>80&&c.scrollWidth<=c.clientWidth+1;})()'),'Contained, usable user records area');
      assert(await evaluate('(()=>{const h=document.querySelector(".users-page-heading").getBoundingClientRect();return h.height>0&&h.left>=0&&h.right<=innerWidth;})()'),'Visible Users heading');
      if(mobile)assert(await evaluate('(()=>{const c=document.querySelector(".users-mobile-card"),r=c.getBoundingClientRect(),m=c.querySelector(".users-more-toggle").getBoundingClientRect();return m.top<r.top+15&&m.right<=r.right&&m.height>=40;})()'),'Mobile accounts without review actions use a compact menu in the corner');
      await evaluate('document.querySelector('+JSON.stringify(record)+'+" input").click()');
      assert(await evaluate('!!document.querySelector(".users-delete-selected")'),'Bulk actions appear on selection');
      await evaluate('document.querySelector('+JSON.stringify(record)+'+" input").click()');
      await click(record+' .users-more-toggle');await ready('.user-action-menu');
      assert(await evaluate('!document.querySelector(".account-review")'),'More actions do not open details');
      await evaluate('document.querySelector(".users-records").dispatchEvent(new Event("scroll"))');
      if(width===1440||width===390)await screenshot('admin-users-directory-'+width);
      await click(record+' '+identity);await ready('.account-review');
      assert(await dialogBounds(),'Tenant details and fixed controls remain within viewport');
      assert(await evaluate('!!document.querySelector(".account-documents-not-required")&&!document.querySelector(".account-review .review-actions")'),'Tenant read-only details');
      await evaluate('document.querySelector(".account-details-overlay").click()');
      assert(await evaluate('!!document.querySelector(".account-review")'),'Backdrop clicks preserve details');
      if(width===1440||width===390)await screenshot('admin-user-tenant-details-'+width);
      await click('.account-details-close');
      await evaluate('document.querySelectorAll('+JSON.stringify(record)+')[1].querySelector('+JSON.stringify(identity)+').click()');await ready('.account-review');
      assert(await dialogBounds(),'Owner detail controls remain within viewport');
      assert.equal(await evaluate('document.querySelectorAll(".account-document-open").length'),2);
      assert(await evaluate('!!document.querySelector(".account-review .review-actions")'),'Pending legacy owner review actions preserved');
      if(width===1440||width===390)await screenshot('admin-user-owner-details-'+width);
      await click('.account-document-open');await ready('.account-document-viewer');await check('user document preview '+width);
      await click('.document-close');assert(await evaluate('!!document.querySelector(".account-review")'),'Document close preserves owner details');
      await click('.account-details-close');
      await evaluate('document.querySelectorAll('+JSON.stringify(record)+')[2].querySelector('+JSON.stringify(identity)+').click()');await ready('app-owner-application-review');
      assert(await dialogBounds(),'Onboarding owner details fit viewport');
      await click('.account-details-close');
      await click('.users-records-card .filter-search-button');await ready('#users-search');
      await input('#users-search','inactive');
      assert.equal(await evaluate('document.querySelectorAll('+JSON.stringify(record)+').length'),1,'Search filters records');
      await check('filtered users '+width);
      console.log('PASS Users records, selection, search, owner/tenant dialogs, document preview at '+width+'x'+height);
    }
    assert.deepEqual(errors,[]);console.log('PASS '+count+' responsive checks');
  }finally{socket?.close();browser.kill();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

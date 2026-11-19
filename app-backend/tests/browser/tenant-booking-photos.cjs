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
const booking={id:1,booking_reference:'BK-PHOTO-CHECK',room_number:'107',room_type:'bedspace',boarding_house_name:'Garden House',owner_id:1,tenant_id:99,monthly_rate:1500,move_in_date:'2026-12-01',move_out_date:null,number_of_occupants:1,status:'rejected',primary_purpose:'Student',created_at:'2026-10-25T00:00:00Z',notes:'Please provide a desk and a chair for studying.',tenant_archive_eligible:true,room_thumbnail:'http://localhost:5000/uploads/booking-photo-a.png',room_image_urls:['http://localhost:5000/uploads/booking-photo-a.png','http://localhost:5000/uploads/booking-photo-b.png','http://localhost:5000/uploads/booking-photo-c.png','http://localhost:5000/uploads/booking-photo-d.png','http://localhost:5000/uploads/booking-photo-e.png']};
function response(req){const p=new URL(req.url).pathname;if(p==='/api/auth/me')return {user,permissions:[]};if(p==='/api/bookings')return [booking];return [];}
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
        if (new URL(request.url).pathname.startsWith('/uploads/')) {
          // Match pending-owner behavior: public photos load without a private API request.
          const authorized = Object.keys(request.headers).some(name => name.toLowerCase() === 'authorization');
          send('Fetch.fulfillRequest', {
            requestId, responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'image/png' }, { name: 'Access-Control-Allow-Origin', value: origin }, {name:'Access-Control-Allow-Credentials',value:'true'},{name:'Access-Control-Allow-Headers',value:'Authorization, Content-Type, X-KALIrent-Session'},{name:'Access-Control-Allow-Methods',value:'GET, OPTIONS'}],
            body: png.split(',')[1],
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
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }, { urlPattern: '*://*/uploads/*' }] });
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



    for(const [width,height] of [[1440,900],[1024,740],[390,740],[320,640],[844,390]]){
      reset(true,'approved');user={...user,id:99,role:'tenant',owner_onboarding_required:false};
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      await evaluate('localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","booking-photo-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(user))+');');
      await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');
      await click('.tenant-booking-row .tenant-room-link');await ready('.tenant-booking-dialog');
      assert.equal(await evaluate('document.querySelector(".tenant-photo-toggle").getAttribute("aria-expanded")'),'false');
      await click('.tenant-photo-toggle');
      await ready('.room-photo-stage img');
      await wait(100);
      const layout=await evaluate('(()=>{const card=document.querySelector(".tenant-booking-dialog"),body=card.querySelector(".tenant-booking-dialog-body"),section=card.querySelector(".tenant-detail-photos"),gallery=card.querySelector("#tenant-booking-photo-gallery"),image=gallery.querySelector(".room-photo-stage img"),r=card.getBoundingClientRect(),b=body.getBoundingClientRect(),s=section.getBoundingClientRect(),g=gallery.getBoundingClientRect(),i=image.getBoundingClientRect(),f=card.querySelector("footer").getBoundingClientRect();return {section:s.height,gallery:g.height,photo:i.height,clipped:s.bottom<g.bottom-1,bodyScroll:body.scrollHeight>body.clientHeight,left:r.left,right:r.right,top:r.top,bottom:r.bottom,footer:f.bottom,visible:Math.min(i.bottom,b.bottom)>Math.max(i.top,b.top),loaded:image.complete&&image.naturalWidth>0};})()');
      console.log('LAYOUT '+width+' '+JSON.stringify(layout));
      assert(!layout.clipped&&layout.photo>=140&&layout.section>=layout.gallery,'Expanded photo gallery must not be compressed or clipped');
      assert(layout.visible&&layout.loaded,'A real room photo is loaded and visible in the scrollable body');
      assert(layout.left>=0&&layout.right<=width+1&&layout.top>=0&&layout.bottom<=height+1&&layout.footer<=height,'Dialog and footer fit viewport');
      assert.equal(await evaluate('document.querySelector(".photo-count").textContent.trim()'),'1 / 5');
      await click('.tenant-booking-dialog .photo-next');assert.equal(await evaluate('document.querySelector(".photo-count").textContent.trim()'),'2 / 5');
      await click('.tenant-booking-dialog .photo-open');await ready('.room-photo-viewer[open]');await check('tenant booking enlarged photos '+width);
      await click('.room-photo-viewer .photo-next');assert.equal(await evaluate('document.querySelector(".room-photo-viewer header span").textContent.trim()'),'Photo 3 of 5');
      await click('.photo-viewer-close');assert(await evaluate('!!document.querySelector(".tenant-booking-dialog")'),'Enlargement closes back to booking details');
      if([1440,390].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'tenant-booking-expanded-photos-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await click('.tenant-photo-toggle');assert(await evaluate('!document.querySelector("#tenant-booking-photo-gallery")'),'Photos can collapse without losing booking details');
      console.log('PASS tenant booking photo visibility, five-photo navigation and enlargement at '+width+'x'+height);
    }
    assert.deepEqual(errors,[]);console.log('PASS '+count+' responsive gallery checks');
  }finally{socket?.close();browser.kill();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

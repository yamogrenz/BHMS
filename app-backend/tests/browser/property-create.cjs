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
let submitted, draft = null;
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
 const endpoint=new URL(req.url).pathname;
 if(endpoint==='/api/boarding-houses/draft'){
   if(req.method==='PUT'){draft={payload:JSON.parse(req.postData)};return {message:'Draft saved'};}
   if(req.method==='DELETE'){draft=null;return {};}
   return draft;
 }
 if(endpoint==='/api/boarding-houses'&&req.method==='POST'){submitted=JSON.parse(req.postData);draft=null;return {id:91,status:'pending',...submitted};}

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
        if (browserSessionFixture.bootstrap(request, requestId, send, origin, error => errors.push(error.message))) return;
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
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-KALIrent-Session' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' },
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
    await send('Page.addScriptToEvaluateOnNewDocument', { source: browserSessionFixture.source });
    await send('Runtime.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }, { urlPattern: '*://*/uploads/profile/*' }] });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: origin });
    await ready('.home-page');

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

    for (const [width,height] of [[1440,900],[1100,680],[768,900],[390,740],[320,740]]) {
      reset(true,'approved');user.owner_onboarding_required=false;
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      await evaluate('localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","property-browser-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(user))+');');
      await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});
      await click('.owner-inventory-actions .dashboard-add-button');
      await ready('.property-wizard[open]');
      await check('property details '+width);
      assert(await evaluate('document.querySelector(".property-wizard button[type=submit]").disabled'));
      await input('[name=propertyName]','Private draft house');await click('.draft-save');await ready('.draft-footer-status.saved');
      assert.equal(await evaluate('document.querySelector(".draft-footer-status").textContent.trim()'),'✓ Draft saved');
      assert(await evaluate('document.querySelector(".draft-save").textContent.trim()==="Discard draft"&&!document.querySelector(".draft-menu-trigger")'),'A saved draft must replace Save with Discard and have no three-dot menu');
      assert(await evaluate('!document.querySelector(".draft-message:not(.draft-warning)")'),'Saved feedback belongs in the footer');
      await check('saved draft footer '+width);
      if(width===1440||width===390||width===320){
        const shot=await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(artifacts,'property-draft-saved-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
      const footerStatus=await evaluate('(()=>{const status=document.querySelector(".draft-footer-status").getBoundingClientRect(),save=document.querySelector(".draft-save").getBoundingClientRect();return {top:status.top,bottom:status.bottom,left:status.left,saveTop:save.top,saveLeft:save.left,saveRight:save.right};})()');
      assert(width<=700?footerStatus.bottom<=footerStatus.saveTop:footerStatus.left>=footerStatus.saveRight,'Draft status should be beside Save on desktop and above the buttons on mobile: '+JSON.stringify(footerStatus));
      const savedFooterTop=await evaluate('document.querySelector(".wizard-footer").getBoundingClientRect().top');
      await input('[name=propertyName]','Changed draft house');
      assert.equal(await evaluate('document.querySelector(".draft-footer-status").textContent.trim()'),'Unsaved changes');
      assert.equal(await evaluate('document.querySelector(".draft-save").textContent.trim()'),'Save draft');
      assert.equal(await evaluate('document.querySelector(".wizard-footer").getBoundingClientRect().top'),savedFooterTop,'Editing must not shift the footer');
      assert(draft&&draft.payload.property.name==='Private draft house'&&draft.payload.propertyPhotos.length===0,'Incomplete drafts should save without photos');
      await click('.wizard-close');await click('.owner-inventory-actions .dashboard-add-button');await ready('.draft-footer-status.saved');
      assert.equal(await evaluate('document.querySelector("[name=propertyName]").value'),'Private draft house');
      await click('.draft-discard');await ready('.action-confirmation[open]');await check('discard draft confirmation '+width);
      assert(draft&&draft.payload.property.name==='Private draft house','Opening confirmation must not discard the draft');
      if(width===1440||width===390||width===320){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'property-discard-confirmation-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(80);
      assert(await evaluate('!!document.querySelector(".property-wizard[open]")&&!document.querySelector(".action-confirmation")&&document.activeElement.classList.contains("draft-discard")'),'Escape should close only the discard confirmation and return focus');
      assert(draft,'Escape must keep the saved draft');
      await click('.draft-discard');await ready('.action-confirmation[open]');await click('.action-cancel');
      assert(draft&&await evaluate('document.querySelector("[name=propertyName]").value==="Private draft house"'),'Cancel must preserve the saved draft and current entries');
      await click('.draft-discard');await ready('.action-confirmation[open]');await click('.action-confirm');await wait(120);assert.equal(draft,null);
      assert(await evaluate('!document.querySelector(".action-confirmation")&&document.querySelector(".draft-footer-status").textContent.trim()===""&&document.querySelector(".draft-save").textContent.trim()==="Save draft"'),'Confirmed discard should clear the form and restore Save draft');
      await input('[name=propertyName]','Garden House');await input('[name=address]','12 Test Street');
      await input('[name=propertyEmail]','owner@example.test');await input('[name=contact]','09123456789');
      await input('[name=propertyRules]','No smoking. Quiet hours after 10 PM.');
      await click('.barangay-trigger');
      await evaluate('[...document.querySelectorAll(".barangay-option")].find(e=>e.textContent.trim()==="Estancia").click()');
      await wait(100);
      assert(await evaluate('document.querySelector(".property-wizard button[type=submit]").disabled'),'A listing photo is required before continuing');
      await evaluate('(()=>{const input=document.querySelector("app-property-photo-picker input"),data=new DataTransfer();for(let i=0;i<2;i++)data.items.add(new File([Uint8Array.from(atob('+JSON.stringify(png.split(',')[1])+'),c=>c.charCodeAt(0))],"boarding-house-"+i+".png",{type:"image/png"}));input.files=data.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()');
      await ready('.listing-photo-open');await check('listing photo picker '+width);
      await click('.listing-photo-open');await ready('.room-photo-viewer[open]');await check('listing photo larger '+width);await click('.photo-viewer-close');
      await evaluate('document.querySelectorAll(".listing-photo-actions button")[1].click()');await wait(70);
      assert.equal(await evaluate('document.querySelectorAll(".listing-cover").length'),1,'There should be one cover photo');
      if(width===1440||width===390){
        await evaluate('document.querySelector(".wizard-body").scrollTop=0');
        const shot=await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(artifacts,'property-create-details-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
      await click('.property-wizard button[type=submit]');
      await ready('[name=permitNumber]');
      const start=await evaluate('(()=>{const body=document.querySelector(".wizard-body"),heading=document.querySelector("#permit-photo-title");return {scroll:body.scrollTop,focus:document.activeElement.id,visible:heading.getBoundingClientRect().top>=body.getBoundingClientRect().top};})()');
      assert(start.scroll<=1&&start.focus==='permit-photo-title'&&start.visible,'Step two must start at the permit photo heading: '+JSON.stringify(start));
      await check('permit fields '+width);
      assert(await evaluate('parseFloat(getComputedStyle(document.querySelector(".permit-upload-heading")).paddingBottom)===0'),'Photo heading must not inherit dashboard header spacing');
      await evaluate('(()=>{const input=document.querySelector(".wizard-photo-picker input");const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob('+JSON.stringify(png.split(',')[1])+'),c=>c.charCodeAt(0))],"permit.png",{type:"image/png"}));input.files=data.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()');
      await ready('.wizard-photos img');
      assert(await evaluate('(()=>{const photo=document.querySelector(".photo-open").getBoundingClientRect(),panel=document.querySelector(".permit-upload").getBoundingClientRect(),upload=document.querySelector(".wizard-photo-picker").getBoundingClientRect();return photo.width>=panel.width*.85&&photo.height>=200&&upload.height<=44;})()'),'Permit preview should dominate compact upload controls');
      await click('.photo-open');await ready('.room-photo-viewer[open]');
      await check('permit larger '+width);await click('.photo-viewer-close');
      await evaluate('(()=>{const input=document.querySelector(".wizard-photo-picker input"),data=new DataTransfer();for(let i=0;i<2;i++)data.items.add(new File([Uint8Array.from(atob('+JSON.stringify(png.split(',')[1])+'),c=>c.charCodeAt(0))],"permit-"+i+".png",{type:"image/png"}));input.files=data.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()');
      await ready('.permit-thumbnails');await click('.permit-photo-arrow.next');
      assert.equal(await evaluate('document.querySelector(".photo-open img").alt'),'Mayor\u2019s Permit photo 2');
      await click('.photo-remove');
      assert.equal(await evaluate('document.querySelector(".photo-open img").alt'),'Mayor\u2019s Permit photo 1');
      assert.equal(await evaluate('document.querySelectorAll(".permit-thumbnails button").length'),0);
      await input('[name=issuedDate]','2026-01-05');await input('[name=expiryDate]','2026-12-31');
      await input('[name=permitNumber]','BP-2026-TEST');await input('[name=plateNumber]','0042');
      await input('[name=permitYear]','2026');await input('[name=classification]','NEW');
      await click('.wizard-footer .secondary');await ready('[name=propertyName]');
      assert.equal(await evaluate('document.querySelector("[name=propertyName]").value'),'Garden House');
      await click('.property-wizard button[type=submit]');await ready('[name=permitNumber]');
      assert.equal(await evaluate('document.querySelector(".wizard-body").scrollTop'),0,'Returning to step two must also start at the top');
      assert.equal(await evaluate('document.activeElement.id'),'permit-photo-title');
      assert.equal(await evaluate('document.querySelector("[name=plateNumber]").value'),'0042');
      assert.equal(await evaluate('document.querySelectorAll(".wizard-photos img").length'),1);
      await check('completed permit '+width);
      if(width===1440||width===390){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'property-create-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await click('.property-wizard button[type=submit]');await wait(250);
      assert(submitted,'No property submitted');assert.equal(submitted.propertyImages.length,2);assert.equal(submitted.permitImages.length,1);assert.equal(submitted.permitDetails.plateNumber,'0042');assert.equal(submitted.permitDetails.permitYear,2026);assert.equal(submitted.barangay,'Estancia');
      assert.equal(await evaluate('!!document.querySelector(".property-wizard[open]")'),false);
      await click('.owner-inventory-actions .dashboard-add-button');await ready('[name=propertyName]');
      assert.equal(await evaluate('document.querySelector("[name=propertyName]").value'),'');
      await click('.wizard-close');
      console.log('PASS two-step form, photo enlargement, preservation, submission and reset at '+width+'x'+height);
    }
    assert.deepEqual(errors,[]);console.log('PASS '+count+' responsive checks');
  } finally {socket?.close();browser.kill();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});


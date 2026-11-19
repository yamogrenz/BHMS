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
function response(req){
  const p=new URL(req.url).pathname;
  if(p==='/api/auth/me')return {user,permissions:[]};
  if(p==='/api/boarding-houses/manage')return properties.map(adminProperty);
  if(p==='/api/boarding-houses/mine')return properties;
  const permitMatch=p.match(/^\/api\/boarding-houses\/(\d+)\/permit$/);
  if(permitMatch){
    const index=Number(permitMatch[1])-1,property=adminProperty(properties[index],index),year=new Date().getFullYear();
    const details={permitYear:year,issuedDate:year+'-01-01',expiryDate:year+'-12-31',permitNumber:'PERMIT-'+property.id,plateNumber:'PLATE-'+property.id,classification:'RENEWAL'};
    return {property_id:property.id,property_name:property.name,property_status:property.status,revision:0,status:property.permit_status,renewal_status:property.permit_renewal_pending?'under_review':null,can_review:true,can_accept_new_requests:property.status==='approved'&&property.permit_status==='valid',expires_on:property.permit_status==='valid'?year+'-12-31':null,days_remaining:30,permit_details:null,history:[],submissions:property.permit_renewal_pending?[{id:property.id,status:'pending',permit_year:year,permit_details:details,permit_images:[png],review_note:'',created_at:now}]:[]};
  }
  return [];
}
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


    for(const [width,height] of [[1440,900],[1100,740],[768,900],[390,740],[320,740]]){
      reset(true,'approved');user.role='admin';user.owner_onboarding_required=false;
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      await evaluate('localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","property-view-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(user))+');');
      await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.admin-property-card');
      await check('admin grid '+width);
      assert(await evaluate('(()=>{const cards=[...document.querySelectorAll(".admin-property-card")].map(e=>e.getBoundingClientRect());return cards.every(a=>cards.every(b=>Math.abs(a.top-b.top)>1||Math.abs(a.bottom-b.bottom)<1));})()'),'Grid cards in each row must share the same bottom edge when review actions are present');
      const gridHeight=await evaluate('document.querySelector(".admin-property-card").getBoundingClientRect().height');
      if(width<=850){
        assert(await evaluate('(()=>{const [a,b]=[...document.querySelectorAll(".admin-property-card")].map(e=>e.getBoundingClientRect());return Math.abs(a.top-b.top)<1&&b.left>=a.right&&Math.abs(a.width-b.width)<1;})()'),'Mobile admin grid should have two equal-width portrait cards');
        const actions=await evaluate('[...document.querySelectorAll(".admin-property-card-footer button")].map(e=>{const r=e.getBoundingClientRect(),c=e.closest(".admin-property-card").getBoundingClientRect();return {height:r.height,left:r.left-c.left,right:c.right-r.right,bottom:c.bottom-r.bottom};})');
        assert(actions.every(r=>r.height>=40&&r.left>=0&&r.right>=-1&&r.bottom>=-1),'Grid review actions should remain contained and usable: '+JSON.stringify(actions));
      }
      if(width===390){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-grid-390.png'),Buffer.from(shot.data,'base64'));}
      assert(await evaluate('(()=>{const r=document.querySelector(".admin-property-view-toggle").getBoundingClientRect();return r.width>0&&r.right<=innerWidth;})()'),'Toggle must remain visible');
      await click('.admin-property-view-toggle [aria-label="List view"]');await ready('.admin-properties-list');await wait(200);await check('admin list '+width);
      assert.equal(await evaluate('document.querySelector(".admin-properties-grid").dataset.view'),'list');
      assert.equal(await evaluate('document.querySelectorAll(".admin-property-card").length'),18);
      assert.equal(await evaluate('document.querySelectorAll(".admin-property-approve").length'),6);
      assert(await evaluate('[...document.querySelectorAll(".admin-property-card")].every(c=>c.scrollWidth<=c.clientWidth+1)'),'List records must not overflow');
      assert(await evaluate('[...document.querySelectorAll(".admin-property-card")].every(card=>{const controls=card.querySelector(".admin-property-list-controls"),stats=card.querySelectorAll(".admin-property-card-statistics strong");return controls.querySelector(".admin-property-more")&&(!card.querySelector(".admin-property-card-footer")||controls.contains(card.querySelector(".admin-property-card-footer")))&&stats.length===3&&card.querySelector(".admin-property-compliance .property-permit-label");})'),'Each list record groups actions, shows room totals and retains its permit status');
      if(width>1200)assert(await evaluate('(()=>{const rows=[...document.querySelectorAll(".admin-property-card")].slice(0,4),selectors=[".admin-property-card-header",".admin-property-owner",".admin-property-compliance",".admin-property-card-statistics",".admin-property-list-controls"];return document.querySelector(".admin-property-list-heading").getBoundingClientRect().height>0&&selectors.every(selector=>{const positions=rows.map(row=>row.querySelector(selector).getBoundingClientRect().left);return Math.max(...positions)-Math.min(...positions)<1;});})()'),'Property columns must line up across pending and active records');
      assert(await evaluate('(()=>{return [...document.querySelectorAll(".admin-property-card-footer")].every(footer=>{const card=footer.closest(".admin-property-card"),approve=footer.querySelector(".admin-property-approve").getBoundingClientRect(),reject=footer.querySelector(".admin-property-reject").getBoundingClientRect(),more=card.querySelector(".admin-property-more").getBoundingClientRect(),bounds=card.getBoundingClientRect();return Math.abs((approve.top+approve.bottom)/2-(more.top+more.bottom)/2)<=3&&more.left-approve.right>=3&&more.left-approve.right<=16&&reject.right<=approve.left&&more.right<=bounds.right-4&&reject.left>=bounds.left&&approve.height>=36;});})()'),'Reject and Approve must align at the right edge beside the three-dot menu in list view');
      if([1440,390,320].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-actions-right-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      for(const action of ['approve','reject']){
        await click('.admin-property-card-footer .admin-property-'+action);await ready('app-action-confirmation dialog[open]');
        assert(await evaluate('!document.querySelector(".admin-property-details")'),'A review action opens confirmation without opening the property details');
        await check('admin list '+action+' confirmation '+width);
        await click('app-action-confirmation .action-cancel');
        assert(await evaluate('!document.querySelector("app-action-confirmation")'),'Cancelling review returns to the list');
      }
      if(width>=1200)assert(await evaluate('document.querySelector(".admin-property-card").getBoundingClientRect().height')<gridHeight,'List should be more compact than grid');
      if(width<=700){
        const rows=await evaluate('(()=>{const cards=[...document.querySelectorAll(".admin-property-card")];return cards.map(c=>({height:c.getBoundingClientRect().height,pending:!!c.querySelector(".admin-property-approve")}));})()');
        assert(rows.every(r=>r.height<=(r.pending?235:195)),'Mobile rows must fit their information and usable review actions compactly: '+JSON.stringify(rows));
        assert(rows.every(r=>r.height<gridHeight*.8),'Mobile list should be clearly shorter than grid cards');
        assert(await evaluate('(()=>{const card=document.querySelector(".admin-property-card"),header=card.querySelector(".admin-property-card-header").getBoundingClientRect(),owner=card.querySelector(".admin-property-owner").getBoundingClientRect(),permit=card.querySelector(".admin-property-compliance").getBoundingClientRect();return owner.top>=header.bottom&&owner.right<=permit.left+1;})()'),'Mobile owner and permit information should share a clear row beneath the property');
      }
      if(width===390){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-compact-list-390.png'),Buffer.from(shot.data,'base64'));}
      await click('.admin-property-more');await ready('.admin-property-menu');
      assert.equal(await evaluate('!!document.querySelector(".admin-property-details")'),false,'More actions must not open details');
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(100);
      await click('.admin-property-card');await ready('.admin-property-details');await check('admin list details '+width);
      const detail=await evaluate('(()=>{const card=document.querySelector(".admin-property-review"),body=card.querySelector(".admin-property-details-body"),header=card.querySelector(".admin-property-details-header").getBoundingClientRect(),footer=card.querySelector(".admin-property-details-footer").getBoundingClientRect(),r=card.getBoundingClientRect(),b=body.getBoundingClientRect(),info=card.querySelector(".property-detail-information").getBoundingClientRect(),gallery=card.querySelector(".admin-property-gallery").getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,bodyTop:b.top,bodyBottom:b.bottom,headerBottom:header.bottom,footerTop:footer.top,footerBottom:footer.bottom,first:body.firstElementChild.className,last:body.lastElementChild.id,infoTop:info.top,infoBottom:info.bottom,galleryTop:gallery.top,bodyScroll:body.scrollHeight>body.clientHeight};})()');
      assert(detail.left>=0&&detail.right<=width&&detail.top>=0&&detail.bottom<=height&&detail.bodyTop>=detail.headerBottom-1&&detail.bodyBottom<=detail.footerTop+1&&detail.footerBottom<=height,'Admin details must fit with fixed header and footer: '+JSON.stringify(detail));
      assert(detail.first.includes('admin-property-statistics')&&detail.last==='admin-property-permit-section','Statistics must lead and the permit section must be last');
      if(width<=650)assert(detail.galleryTop>=detail.infoBottom,'Mobile must show the information before the photos');
      else assert(Math.abs(detail.infoTop-detail.galleryTop)<2,'Desktop information and photos should share a row');
      assert(await evaluate('!document.querySelector(".admin-property-review .property-detail-about")&&document.querySelectorAll(".admin-property-review .permit-state").length===1'),'Empty descriptions should not occupy a card and the permit panel should have one status badge');
      const footerTop=detail.footerTop;
      if([1440,390,320].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-clean-details-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await click('.admin-property-permit-jump');await wait(400);
      assert(await evaluate('(()=>{const section=document.querySelector("#admin-property-permit-section"),body=document.querySelector(".admin-property-review .admin-property-details-body"),r=section.getBoundingClientRect(),b=body.getBoundingClientRect();return document.activeElement===section&&r.top<b.bottom&&r.bottom>b.top;})()'),'The permit badge must jump to its visible section');
      assert(Math.abs(await evaluate('document.querySelector(".admin-property-review .admin-property-details-footer").getBoundingClientRect().top')-footerTop)<1,'Jumping to permit details must not move the footer');
      if([1440,390].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-bottom-permit-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await evaluate('document.querySelector(".admin-property-review .admin-property-details-body").scrollTop=0');await wait(70);
      await click('.admin-property-review [aria-label="Next property photo"]');
      assert.equal(await evaluate('document.querySelector(".admin-property-review .admin-property-photo-controls span").textContent.trim()'),'2 / 2');
      await click('.admin-property-review .admin-property-photo-open');await ready('.room-photo-viewer[open]');
      await check('admin enlarged property gallery '+width);
      assert.equal(await evaluate('document.querySelector(".room-photo-viewer header span").textContent.trim()'),'Photo 2 of 2');
      assert(await evaluate('document.querySelector(".admin-property-review").hasAttribute("inert")'),'Enlarged gallery makes parent details inactive');
      const enlargedPhoto=await evaluate('document.querySelector(".photo-viewer-stage img").getAttribute("src")');
      await click('.room-photo-viewer .photo-next');
      assert.equal(await evaluate('document.querySelector(".room-photo-viewer header span").textContent.trim()'),'Photo 1 of 2');
      assert.notEqual(await evaluate('document.querySelector(".photo-viewer-stage img").getAttribute("src")'),enlargedPhoto,'Next arrow displays another property photo');
      await click('.room-photo-viewer .photo-previous');
      assert.equal(await evaluate('document.querySelector(".photo-viewer-stage img").getAttribute("src")'),enlargedPhoto);
      assert(await evaluate('(()=>{const v=document.querySelector(".room-photo-viewer"),r=v.getBoundingClientRect();return [...v.querySelectorAll(".photo-previous,.photo-next")].every(e=>{const b=e.getBoundingClientRect();return b.width>=40&&b.height>=40&&b.left>=r.left&&b.right<=r.right&&b.top>=r.top&&b.bottom<=r.bottom;});})()'),'Both navigation arrows remain visible and usable');
      if([1440,390].includes(width)){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-enlarged-gallery-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});await wait(70);
      assert.equal(await evaluate('document.querySelector(".room-photo-viewer header span").textContent.trim()'),'Photo 1 of 2');
      await click('.photo-viewer-close');
      assert(await evaluate('!!document.querySelector(".admin-property-review")&&!document.querySelector(".admin-property-review").hasAttribute("inert")&&document.activeElement===document.querySelector(".admin-property-review .admin-property-photo-open")'),'Closing gallery preserves property details and restores focus');
      await click('.admin-property-details-close');
      await send('Page.reload');await ready('.admin-properties-list');
      await click('.admin-properties-card .filter-search-button');await ready('#admin-properties-search');await input('#admin-properties-search','House 18');
      assert.equal(await evaluate('document.querySelectorAll(".admin-property-card").length'),1);
      await click('.admin-properties-card .filter-search-button');
      await click('.admin-property-view-toggle [aria-label="Grid view"]');assert.equal(await evaluate('document.querySelectorAll(".admin-property-card").length'),1);
      await click('.admin-property-view-toggle [aria-label="List view"]');await check('admin filtered list '+width);
      if(width===1440||width===390){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-property-list-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      console.log('PASS admin property grid/list, actions, details, filters and preference at '+width+'x'+height);
    }
    for(const [width,height] of (process.argv.includes('--admin-details-only')?[]:[[1440,900],[1100,740],[768,900],[390,740],[320,740]])){
      reset(true,'approved');user.owner_onboarding_required=false;
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
      await evaluate('localStorage.clear();sessionStorage.clear();localStorage.setItem("bhms_token","property-view-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(user))+');');
      await send('Page.navigate',{url:origin+'/dashboard?tab=properties'});await ready('.property-row');
      assert(await evaluate('(()=>{const t=document.querySelector(".owner-view-toggle").getBoundingClientRect();return t.width>0&&t.left>=0&&t.right<=innerWidth;})()'),'Owner Grid/List toggle must be visible on every device');
      for(const view of ['list','grid']){
        await click('.owner-view-toggle [aria-label="'+(view==='list'?'List':'Grid')+' view"]');
        await check('owner property '+view+' '+width);
        assert(await evaluate('(()=>{const row=document.querySelector(".property-row").getBoundingClientRect(),box=document.querySelector(".property-icon").getBoundingClientRect(),img=document.querySelector(".property-icon img").getBoundingClientRect();return img.width>0&&img.left>=box.left-1&&img.right<=box.right+1&&img.top>=box.top-1&&img.bottom<=box.bottom+1&&box.top>=row.top&&box.bottom<=row.bottom+1;})()'),'Permit photo must stay inside thumbnail and card in '+view+' at '+width);
        if(width===390||width===1440){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'owner-property-'+view+'-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      }
      await click('.property-row');await ready('.owner-property-details.admin-property-details');
      await check('shared owner property details '+width);
      const bounds=await evaluate('(()=>{const card=document.querySelector(".owner-property-details"),body=card.querySelector(".admin-property-details-body"),header=card.querySelector(".admin-property-details-header"),footer=card.querySelector(".owner-property-actions"),r=card.getBoundingClientRect(),b=body.getBoundingClientRect(),h=header.getBoundingClientRect(),f=footer.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:card.scrollWidth>card.clientWidth+1,bodyBelowHeader:b.top>=h.bottom-1,bodyAboveFooter:b.bottom<=f.top+1,footerVisible:f.bottom<=innerHeight};})()');
      assert(bounds.left>=0&&bounds.right<=width+1&&bounds.top>=0&&bounds.bottom<=height+1&&!bounds.overflow&&bounds.bodyBelowHeader&&bounds.bodyAboveFooter&&bounds.footerVisible,'Shared detail card containment '+JSON.stringify(bounds));
      assert(await evaluate('!document.querySelector(".owner-property-details .admin-property-approve,.owner-property-details .admin-property-reject,.owner-property-details .admin-property-more")'),'Owner must only have owner actions');
      if(width===390||width===1440){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'owner-property-shared-details-'+width+'.png'),Buffer.from(shot.data,'base64'));}
      await click('.owner-property-details [aria-label="Next property photo"]');
      assert.equal(await evaluate('document.querySelector(".owner-property-details .admin-property-photo-controls span").textContent.trim()'),'2 / 2');
      await click('.owner-property-details .admin-property-photo-open');await ready('.room-photo-viewer[open]');await check('owner property enlargement '+width);
      await click('.photo-viewer-close');assert(await evaluate('!!document.querySelector(".owner-property-details")'),'Closing photo should keep details open');
      await click('.owner-property-actions .primary');await ready('.rooms-page');
      assert(await evaluate('(()=>{const t=document.querySelector(".owner-view-toggle").getBoundingClientRect();return t.width>0&&t.left>=0&&t.right<=innerWidth;})()'),'Owner Rooms view controls must also remain visible');
      await check('owner room controls '+width);
      console.log('PASS owner photo containment and mobile layout controls at '+width+'x'+height);
    }
    assert.deepEqual(errors,[]);console.log('PASS '+count+' responsive checks');
  }finally{socket?.close();browser.kill();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});

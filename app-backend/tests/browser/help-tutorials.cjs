// Isolated UI checks: synthetic accounts and mocked API; no database or email writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const {spawn} = require('node:child_process');
const fixture = require('./browser-session-fixture.cjs');
const assets = path.resolve(__dirname, '../../../app-ui/dist/app-ui/browser');
const artifacts = path.resolve(__dirname, '../../artifacts/tutorials');
const wait = ms => new Promise(r => setTimeout(r,ms));
let server, browser, socket;
(async () => {
  fs.mkdirSync(artifacts, {recursive:true});
  server = http.createServer((req,res) => {
    const route = new URL(req.url,'http://local').pathname;
    if (route === '/__browser_fixture__') { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><html><body>Browser fixture</body></html>'); return; }
    const target = path.resolve(assets, '.' + route);
    const file = target.startsWith(assets + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(assets,'index.html');
    res.setHeader('Content-Type', ({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'})[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin = 'http://127.0.0.1:'+server.address().port;
  const probe = http.createServer(); await new Promise(r=>probe.listen(0,'127.0.0.1',r));
  const port = probe.address().port; await new Promise(r=>probe.close(r));
  browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[
    '--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${port}`,
    `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(),'kalirent-tutorials-'))}`,'about:blank',
  ], {windowsHide:true,stdio:'ignore'});
  let targets;
  for(let i=0;i<100;i++){try{targets=await(await fetch(`http://127.0.0.1:${port}/json`)).json();if(targets.length)break;}catch{}await wait(100);}
  assert(targets?.length,'Browser did not start');
  socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});
  let seq=0; const pending=new Map(), errors=[];
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},15000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data);
    if(data.id){const p=pending.get(data.id);if(p){clearTimeout(p.timer);pending.delete(data.id);data.error?p.reject(Error(data.error.message)):p.resolve(data.result);}}
    else if(data.method==='Fetch.requestPaused'){
      const {requestId,request}=data.params;
      if(fixture.bootstrap(request,requestId,send,origin,e=>errors.push(e.message)))return;
      const route=new URL(request.url).pathname;
      const payload=route==='/api/auth/me'?{user:currentUser,permissions:[]}:route.includes('summary')?{}:[];
      send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'},{name:'Access-Control-Allow-Headers',value:'Authorization, Content-Type, X-KALIrent-Session'},{name:'Access-Control-Allow-Methods',value:'GET, POST, OPTIONS'}],body:Buffer.from(JSON.stringify(payload)).toString('base64')}).catch(e=>errors.push(e.message));
    } else if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text);
  });
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  const until=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Not found: '+expression+' '+await evaluate('location.href+" "+document.body.innerText.slice(0,900)'));};
  const click=async expression=>{assert(await evaluate(`(()=>{const el=${expression};if(!el)return false;el.click();return true;})()`),expression);await wait(80);};
  await send('Runtime.enable'); await send('Page.enable');
  await send('Fetch.enable',{patterns:[{urlPattern:'*/api/*'}]});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:fixture.source});
  let currentUser;
  for(const role of ['tenant','owner']){
    currentUser={id:role==='tenant'?9901:9902,role,full_name:'Tutorial '+role,email:role+'@example.test',is_active:true,owner_verification_status:'approved',owner_application_status:'approved',owner_onboarding_required:false,email_verified_at:'2026-11-01T00:00:00Z'};
    await send('Page.navigate',{url:origin+'/__browser_fixture__'});await until('document.body?.textContent === "Browser fixture"');
    await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(currentUser))})`);
    await send('Page.navigate',{url:origin+'/dashboard'});
    await until('!!document.querySelector(".tutorial-dialog[open]")');
    assert(await evaluate('document.querySelector(".tutorial-dialog").textContent.includes("Welcome to your workspace")'));
    const welcomeText = role === 'owner' ? 'setting up your property' : 'finding a room';
    assert(await evaluate(`document.querySelector('.tutorial-dialog').textContent.includes(${JSON.stringify(welcomeText)})`));
    await click('document.querySelector(".tutorial-footer .tutorial-primary")');
    await until('!!document.querySelector(".tutorial-highlight")');
    for(const [width,height,label] of [[1440,900,'desktop'],[390,844,'mobile'],[320,568,'small-mobile']]){
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});await wait(80);
      const bounds=await evaluate(`(()=>{const d=document.querySelector('.tutorial-dialog'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,footer:f.bottom,overflow:d.scrollWidth>d.clientWidth+1};})()`);
      assert(bounds.left>=0&&bounds.right<=width+1&&bounds.top>=0&&bounds.bottom<=height+1&&!bounds.overflow,JSON.stringify(bounds));
      assert(bounds.footer<=height+1,'Footer visible');
      const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${role}-${label}.png`),Buffer.from(shot.data,'base64'));
    }
    await click('document.querySelector(".tutorial-footer .tutorial-primary")');
    await click('document.querySelector(".tutorial-close")');
    // Reopen using the actual shared profile menu.
    await click('document.querySelector(".toolbar-profile")');
    for (const [width,height,label] of [[1440,900,'desktop'],[390,844,'mobile']]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
      for (const expanded of [false,true]) {
        if (expanded) await click('document.querySelector(".toolbar-legal:not(.toolbar-security) summary")');
        const gap = await evaluate(`(()=>{const legal=document.querySelector('.toolbar-legal:not(.toolbar-security)'),help=[...document.querySelectorAll('.toolbar-account-action')].find(x=>x.textContent.includes('Help & tutorials'));return help.getBoundingClientRect().top-legal.getBoundingClientRect().bottom;})()`);
        assert(gap >= 6, role+' '+label+' profile menu gap: '+gap);
      }
      await click('document.querySelector(".toolbar-legal:not(.toolbar-security) summary")');
      const menuShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${role}-profile-${label}.png`),Buffer.from(menuShot.data,'base64'));
    }
    await click('[...document.querySelectorAll(".toolbar-account-action")].find(x=>x.textContent.includes("Help & tutorials"))');
    await until('document.querySelectorAll(".tutorial-topic").length===' + (role === 'owner' ? 7 : 6));
    assert(await evaluate(`document.querySelector('.tutorial-topic').textContent.includes(${JSON.stringify(role==='owner'?'Complete owner verification':'Find and save a room')})`));
    await click('document.querySelector(".tutorial-topic")');
    await click('document.querySelector(".tutorial-feature")');
    await until(role==='owner'?'location.pathname==="/owner-onboarding"':'location.pathname==="/browse"');
    assert(!(await evaluate('!!document.querySelector(".tutorial-dialog[open]")')));
    // Return to the same account: no unsolicited welcome after Skip/Close/start.
    await send('Page.navigate',{url:origin+'/dashboard'});await until('!!document.querySelector("app-dashboard-toolbar")');
    assert(!(await evaluate('!!document.querySelector(".tutorial-dialog[open]")')));
    if (role === 'owner') {
      await click('document.querySelector(".toolbar-profile")');
      await click('[...document.querySelectorAll(".toolbar-account-action")].find(x=>x.textContent.includes("Help & tutorials"))');
      await click('[...document.querySelectorAll(".tutorial-topic")].find(x=>x.textContent.includes("Add rooms and set visibility"))');
      await click('document.querySelector(".tutorial-footer .tutorial-primary")');
      await click('document.querySelector(".tutorial-footer .tutorial-primary")');
      assert(await evaluate('document.querySelector(".tutorial-instruction").textContent.includes("You can save a hidden room without photos")'));
      await click('document.querySelector(".tutorial-footer .tutorial-primary")');
      assert(await evaluate('document.querySelector(".tutorial-instruction").textContent.includes("Keep or upload at least one room photo")'));
      await click('document.querySelector(".tutorial-text-button")');
      await click('[...document.querySelectorAll(".tutorial-topic")].find(x=>x.textContent.includes("Invite a property manager"))');
      await click('document.querySelector(".tutorial-feature")');
      await until('location.pathname==="/property-team"');
      console.log('Owner room-photo guidance and property manager guide navigation passed');
      await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});
      await until('!!document.querySelector("app-owner-leases .filter-summary")');
      for (const [width,height,label] of [[1440,900,'desktop'],[390,844,'mobile'],[900,500,'short-desktop']]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
        await click('document.querySelector("app-owner-leases .filter-summary")');
        const rows=await evaluate(`(()=>{const bar=document.querySelector('app-owner-leases .lease-filter-bar'),b=bar.getBoundingClientRect();return {width:b.width,fields:[...bar.querySelectorAll('select')].map(x=>{const r=x.getBoundingClientRect();return {left:r.left,top:r.top,bottom:r.bottom,width:r.width};})};})()`);
        assert.equal(rows.fields.length,3);
        rows.fields.forEach((r,i)=>{assert(Math.abs(r.width-rows.width)<2,'Full-width lease filter');if(i){assert(r.top>rows.fields[i-1].bottom,'Three distinct filter rows');assert(Math.abs(r.left-rows.fields[0].left)<2,'Aligned filters');}});
        const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`owner-lease-filters-${label}.png`),Buffer.from(shot.data,'base64'));
        await click('document.querySelector("app-owner-leases .filter-show-results")');
      }
      console.log('Owner lease filters: three full-width rows on desktop, mobile and short screens passed');
    }
    console.log(role+': first visit, replay, feature navigation, persistence and 3 viewport checks passed');
  }
  assert.deepEqual(errors,[],'Browser runtime errors');
  console.log('Tutorial browser checks passed. Screenshots: artifacts/tutorials');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{socket?.close();browser?.kill();server?.close();});

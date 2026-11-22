// Synthetic API and accounts only; this check never writes application data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {spawn}=require('node:child_process');
const fixture=require('./browser-session-fixture.cjs');
const assets=path.resolve(__dirname,'../../../app-ui/dist/app-ui/browser');
const artifacts=path.resolve(__dirname,'../../artifacts/owner-lease-archive');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let server,browser,socket;
(async()=>{
  fs.mkdirSync(artifacts,{recursive:true});
  server=http.createServer((req,res)=>{
    const route=new URL(req.url,'http://local').pathname;
    if(route==='/__fixture__'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><body>Fixture</body>');return;}
    const target=path.resolve(assets,'.'+route),file=target.startsWith(assets+path.sep)&&fs.existsSync(target)&&fs.statSync(target).isFile()?target:path.join(assets,'index.html');
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${port}`,`--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(),'kalirent-lease-archive-'))}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let targets;for(let i=0;i<100;i++){try{targets=await(await fetch(`http://127.0.0.1:${port}/json`)).json();if(targets.length)break;}catch{}await wait(100);}assert(targets?.length,'Browser starts');
  socket=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let seq=0;const pending=new Map(),errors=[],mutations=[];
  const user={id:9902,role:'owner',full_name:'Archive Owner',email:'owner@example.test',is_active:true,owner_verification_status:'approved',owner_onboarding_required:false,email_verified_at:'2026-11-01T00:00:00Z'};
  const base={booking_id:11,room_id:3,tenant_id:9901,tenant_name:'Sample Tenant',tenant_email:'tenant@example.test',room_number:'101',room_type:'bedspace',boarding_house_name:'Sample House',start_date:'2026-01-01',end_date:'2026-02-01',monthly_rate:1500,status:'ended',booking_status:'completed',current_payment_status:'not_due',current_remaining_amount:0,number_of_occupants:1,capacity:5};
  let leases=[{...base,id:1,public_reference:'LSE-ACTIVE',room_number:'100',status:'active',booking_status:'confirmed',end_date:null},{...base,id:2,public_reference:'LSE-ENDED'},{...base,id:3,public_reference:'LSE-ARCHIVED',owner_archived_at:'2026-11-21T01:00:00Z'}];
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},15000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data);if(data.id){const call=pending.get(data.id);if(call){clearTimeout(call.timer);pending.delete(data.id);data.error?call.reject(Error(data.error.message)):call.resolve(data.result);}return;}
    if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);
    if(data.method!=='Fetch.requestPaused')return;
    const {requestId,request}=data.params;if(fixture.bootstrap(request,requestId,send,origin,error=>errors.push(error.message)))return;
    const route=new URL(request.url).pathname;let payload=[];
    if(route==='/api/auth/me')payload={user,permissions:[]};
    else if(route==='/api/leases')payload=leases;
    else if(request.method==='POST'&&/\/api\/leases\/\d+\/(archive|restore)$/.test(route)){
      mutations.push({route,method:request.method,body:JSON.parse(request.postData)});
      const id=Number(route.split('/').at(-2)),restore=route.endsWith('/restore'),timestamp=new Date().toISOString();
      leases=leases.map(lease=>lease.id===id?{...lease,owner_archived_at:restore?null:timestamp,owner_lifecycle_history:[{id:1,action:restore?'restored':'archived',created_at:timestamp,actor_id:user.id,actor_name:user.full_name}]}:lease);
      payload={id,owner_archived_at:restore?null:timestamp};
    }
    send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'},{name:'Access-Control-Allow-Headers',value:'Authorization, Content-Type, X-KALIrent-Session'},{name:'Access-Control-Allow-Methods',value:'GET, POST, OPTIONS'}],body:Buffer.from(JSON.stringify(payload)).toString('base64')}).catch(error=>errors.push(error.message));
  });
  const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
  const until=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Not ready: '+expression+' '+await evaluate('location.href+" "+document.body.innerText.slice(0,1000)'));};
  const click=async expression=>{assert(await evaluate(`(()=>{const el=${expression};if(!el)return false;el.click();return true;})()`),expression);await wait(80);};
  await send('Runtime.enable');await send('Page.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*/api/*'}]});await send('Page.addScriptToEvaluateOnNewDocument',{source:fixture.source});
  await send('Page.navigate',{url:origin+'/__fixture__'});await until('document.body?.textContent==="Fixture"');
  await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});localStorage.setItem('kalirent:tutorials:v1:9902:owner',JSON.stringify({introduced:true,completed:[],steps:{}}));`);
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:origin+'/dashboard?tab=leases'});await until('document.querySelectorAll(".owner-lease-desktop-table tbody tr.lease-record").length===2');
  assert.equal(await evaluate('document.querySelector(".owner-lease-desktop-table .lease-archive-button").textContent.trim()'),'Archive');
  await click('document.querySelector(".owner-lease-desktop-table .lease-archive-button")');await until('!!document.querySelector(".action-confirmation[open]")');
  assert((await evaluate('document.querySelector(".action-confirmation").textContent')).includes('Archive this ended lease?'));
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:5,y:5,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:5,y:5,button:'left',clickCount:1});
  assert(await evaluate('!!document.querySelector(".action-confirmation[open]")'),'Backdrop does not dismiss');
  await click('document.querySelector(".action-cancel")');assert.equal(mutations.length,0,'Cancel sends no mutation');
  await click('document.querySelector(".lease-archive-trigger")');await until('!!document.querySelector(".action-confirmation[open]")');await click('document.querySelector(".action-confirm")');
  await until('document.querySelectorAll(".owner-lease-desktop-table tbody tr.lease-record").length===1');assert.equal(leases.find(lease=>lease.id===2).status,'ended');
  await click('document.querySelectorAll(".lease-archive-tabs button")[1]');await until('document.querySelectorAll(".owner-lease-desktop-table tbody tr.lease-record").length===2');
  await click('document.querySelector(".owner-lease-desktop-table tbody tr.lease-record")');await until('!!document.querySelector(".lease-details-modal")');
  assert.equal(await evaluate('document.querySelector(".lease-archive-trigger").textContent.trim()'),'Restore lease');assert(!(await evaluate('!!document.querySelector(".lease-reactivate-trigger")')),'Restore stays separate from reactivation');
  assert((await evaluate('document.querySelector(".lease-details-body").textContent')).includes('Archive Owner'),'Audit actor is visible');
  await click('document.querySelector(".lease-archive-trigger")');await until('!!document.querySelector(".action-confirmation[open]")');await click('document.querySelector(".action-confirm")');await until('document.querySelectorAll(".owner-lease-desktop-table tbody tr.lease-record").length===1');
  assert.equal(leases.find(lease=>lease.id===2).status,'ended');assert.equal(leases.find(lease=>lease.id===2).owner_archived_at,null);
  await click('document.querySelectorAll(".lease-archive-tabs button")[0]');await until('document.querySelectorAll(".owner-lease-desktop-table tbody tr.lease-record").length===2');
  for(const [width,height,label] of [[1440,900,'desktop'],[390,844,'mobile'],[320,568,'small-mobile']]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});await wait(150);
    assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'No horizontal page overflow '+label);
    const mobile=width<600;
    await click(mobile?'document.querySelector(".owner-lease-mobile-cards .lease-archive-button")':'document.querySelector(".owner-lease-desktop-table .lease-archive-button")');await until('!!document.querySelector(".action-confirmation[open]")');
    const bounds=await evaluate(`(()=>{const d=document.querySelector('.action-confirmation'),r=d.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:d.scrollWidth>d.clientWidth+1};})()`);
    assert(bounds.left>=0&&bounds.right<=width+1&&bounds.top>=0&&bounds.bottom<=height+1&&!bounds.overflow,JSON.stringify(bounds));
    const image=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`confirmation-${label}.png`),Buffer.from(image.data,'base64'));
    await click('document.querySelector(".action-cancel")');await click('document.querySelector(".lease-details-close")');
  }
  assert.equal(mutations.length,2);assert(mutations[0].route.endsWith('/archive'));assert(mutations[1].route.endsWith('/restore'));assert(mutations.every(item=>item.method==='POST'&&item.body.confirmed===true));
  assert.deepEqual(errors,[]);console.log('Archive/restore, confirmation, audit, tenant-status preservation and desktop/mobile layout checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{socket?.close();browser?.kill();server?.close();});

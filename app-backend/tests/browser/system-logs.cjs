// Production UI, synthetic users and mocked APIs. No live account/database writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {spawn}=require('node:child_process'),fixture=require('./browser-session-fixture.cjs');
const assets=path.resolve(__dirname,'../../../app-ui/dist/app-ui/browser'),artifacts=path.resolve(__dirname,'../../artifacts/system-logs');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));let server,browser,socket;
(async()=>{
 fs.mkdirSync(artifacts,{recursive:true});
 server=http.createServer((req,res)=>{const route=new URL(req.url,'http://local').pathname;if(route==='/__fixture__'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><body>Fixture</body>');return;}const target=path.resolve(assets,'.'+route),file=target.startsWith(assets+path.sep)&&fs.existsSync(target)&&fs.statSync(target).isFile()?target:path.join(assets,'index.html');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${port}`,`--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(),'kalirent-system-logs-'))}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let targets;for(let i=0;i<100;i++){try{targets=await(await fetch(`http://127.0.0.1:${port}/json`)).json();if(targets.length)break;}catch{}await wait(100);}assert(targets?.length);
 socket=new WebSocket(targets.find(item=>item.type==='page').webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
 let seq=0;const pending=new Map(),errors=[],requests=[];
 const user={id:9981,role:'admin',full_name:'Logs Admin',email:'logs-admin@example.test',is_active:true,mfa_enabled:true,email_verified_at:'2026-11-01T00:00:00Z'};
 const entry={id:'lease_change:1',source:'lease_change',event_id:'1',tab:'activity',category:'leases',created_at:'2026-11-22T00:00:00.123456Z',actor_name:'Sample Owner',actor_reference:'62ca1d0a-cb81-4106-92df-6dd5048d3932',action:'lease_updated',result:'success',record_reference:'LSE-2111C9559D7A4A609780B9DD',details:{'Monthly rent (PHP)':{from:1500,to:1700},'Lease notes':{changed:true}}};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},15000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
 socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id){const call=pending.get(data.id);if(call){clearTimeout(call.timer);pending.delete(data.id);data.error?call.reject(Error(data.error.message)):call.resolve(data.result);}return;}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text);if(data.method!=='Fetch.requestPaused')return;const {requestId,request}=data.params;if(fixture.bootstrap(request,requestId,send,origin,error=>errors.push(error.message)))return;
  const url=new URL(request.url),route=url.pathname;let payload=[];
  if(route==='/api/auth/me')payload={user,permissions:['*']};
  if(route==='/api/system/logs' && request.method==='GET'){
   requests.push(url.search);const tab=url.searchParams.get('tab');
   payload={entries:tab==='errors'?[{...entry,id:'error:1',source:'error',tab:'errors',category:'system',action:'request_failed',result:'failure',actor_name:'System / unidentified',details:{'Request ID':'62ca1d0a-cb81-4106-92df-6dd5048d3932','HTTP status':500}}]:tab==='security'?[{...entry,id:'auth:1',source:'auth',tab:'security',category:'authentication',action:'login_failed',result:'failure'}]:[{...entry,event_id:url.searchParams.has('cursor')?'2':'1'}],nextCursor:url.searchParams.has('cursor')?null:'page-two'};
   payload.totalEntries=tab==='activity'?50:1;payload.totalPages=tab==='activity'?2:1;payload.pageSize=25;
   if(tab==='security'){
    const access={...entry,id:'access:25',source:'access',event_id:'25',tab,category:'log_access',action:'logs_viewed',actor_name:user.full_name,record_reference:null,details:{'Log tab':'security'}};
    payload.failures=1;
    if(url.searchParams.get('group')==='25'){
     payload.entries=Array.from({length:25},(_,i)=>({...access,id:'access:'+(25-i),event_id:String(25-i)}));
     payload.failures=0;
    }else if(url.searchParams.get('result')!=='failure')payload.entries.push({...access,view_count:25});
    payload.totalEntries=payload.entries.length;
   }
  }else if(route==='/api/system/logs/lease_change/1'){requests.push(route);payload=entry;}
  send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Credentials',value:'true'},{name:'Access-Control-Allow-Headers',value:'Authorization, Content-Type, X-KALIrent-Session'},{name:'Access-Control-Allow-Methods',value:'GET, POST, OPTIONS'}],body:Buffer.from(JSON.stringify(payload)).toString('base64')}).catch(error=>errors.push(error.message));
 });
 const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
 const until=async expression=>{for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Not ready '+expression+' '+await evaluate('document.body.innerText.slice(0,1200)'));};
 const click=async expression=>{assert(await evaluate(`(()=>{const el=${expression};if(!el)return false;el.click();return true;})()`),expression);await wait(100);};
 await send('Runtime.enable');await send('Page.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*/api/*'}]});await send('Page.addScriptToEvaluateOnNewDocument',{source:fixture.source});await send('Page.navigate',{url:origin+'/__fixture__'});await until('document.body?.textContent==="Fixture"');await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))})`);
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:origin+'/dashboard?tab=system-logs'});await until('!!document.querySelector(".log-action")');
 const nav=await evaluate('[...document.querySelectorAll(".sidebar nav .nav-item")].map(item=>item.textContent.trim())');assert(nav.at(-1).includes('System logs'));assert(nav.at(-2).includes('Support inbox'));
 assert(await evaluate('document.querySelector(".logs-pagination span").textContent.trim()==="Page 1 / 2"'));
 await click('document.querySelector(".logs-pagination button:last-child")');await until('document.querySelector(".logs-pagination span").textContent.trim()==="Page 2 / 2"');assert(requests.some(q=>q.includes('cursor=page-two')));
 assert(await evaluate('document.querySelector(".logs-pagination span").title.includes("0 pages remaining")'));
 await click('document.querySelector(".logs-pagination button:first-child")');await until('document.querySelector(".logs-pagination span").textContent.includes("1")');
 await click('document.querySelectorAll(".logs-tabs button")[1]');await until('document.querySelector(".logs-table").textContent.includes("Login failed")');await click('document.querySelectorAll(".logs-tabs button")[2]');await until('document.querySelector(".logs-table").textContent.includes("Server request failed")');await click('document.querySelectorAll(".logs-tabs button")[0]');await until('document.querySelector(".logs-table").textContent.includes("Lease updated")');
 assert(await evaluate('!!document.querySelector(".logs-header .logs-tools .logs-tabs") && ![...document.querySelectorAll(".logs-header button")].some(b=>b.textContent==="Refresh")'));
 const beforePoll=requests.length;await wait(10500);assert(requests.length>beforePoll,'Log data refreshes automatically');assert(await evaluate('document.querySelector(".logs-pagination span").textContent.includes("1")'));
 for(const [width,height,label] of [[1440,900,'desktop'],[390,844,'mobile'],[320,568,'small-mobile']]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});await wait(150);assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'Page width '+label);
  await click('document.querySelectorAll(".logs-tabs button")[1]');
  await until('document.querySelector(".view-count")?.textContent.includes("25")');
  assert(await evaluate('document.querySelector(".failure-filter b").textContent==="1" && document.querySelector(".logs-results").scrollWidth<=document.querySelector(".logs-results").clientWidth+1'));
  const security=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(artifacts,`security-${label}.png`),Buffer.from(security.data,'base64'));
  await click('document.querySelector(".view-count")');
  await until('document.querySelectorAll(".logs-record").length===25 && !document.querySelector(".view-count")');
  await click('document.querySelector(".security-tools button")');
  await until('!!document.querySelector(".view-count")');
  await click('document.querySelector(".failure-filter")');
  await until('document.querySelectorAll(".logs-record").length===1 && document.querySelector(".logs-record").dataset.result==="failure"');
  await click('document.querySelectorAll(".logs-tabs button")[0]');
  await until('document.querySelector(".logs-table")?.textContent.includes("Lease updated")');
  const listBounds=await evaluate(`(()=>{const list=document.querySelector('.logs-results'),r=list.getBoundingClientRect(),f=document.querySelector('.logs-footer').getBoundingClientRect();return{bottom:r.bottom,footerTop:f.top,height:r.height,overflow:list.scrollWidth>list.clientWidth+1};})()`);assert(listBounds.height>=110&&listBounds.bottom<=listBounds.footerTop&&!listBounds.overflow,JSON.stringify({label,...listBounds}));
  const listShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`list-${label}.png`),Buffer.from(listShot.data,'base64'));
  await click('document.querySelector(".filter-search-button")');await until('!!document.querySelector(".filter-inline-input")');
  await evaluate(`(()=>{const input=document.querySelector('.filter-inline-input');input.value='Sample Owner';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);await wait(400);assert(requests.some(query=>new URLSearchParams(query).get('q')==='Sample Owner'),'Expanded search reaches the API');
  const searchBounds=await evaluate(`(()=>{const r=document.querySelector('.filter-inline-input').getBoundingClientRect();return{left:r.left,right:r.right};})()`);assert(searchBounds.left>=0&&searchBounds.right<=width+1,JSON.stringify({label,...searchBounds}));
  const searchShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`search-${label}.png`),Buffer.from(searchShot.data,'base64'));await click('document.querySelector(".filter-search-button")');
  await click('document.querySelector(".filter-summary")');await until('!!document.querySelector(".filter-panel[role=dialog]")');
  const filterBounds=await evaluate(`(()=>{const d=document.querySelector('.filter-panel'),r=d.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:d.scrollWidth>d.clientWidth+1};})()`);assert(filterBounds.left>=0&&filterBounds.right<=width+1&&filterBounds.top>=0&&filterBounds.bottom<=height+1&&!filterBounds.overflow,JSON.stringify({label,...filterBounds}));
  const filtersShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`filters-${label}.png`),Buffer.from(filtersShot.data,'base64'));await click('document.querySelector(".filter-close")');
  await click('document.querySelector(".logs-record td:first-child")');await until('!!document.querySelector(".logs-dialog[open]") && document.querySelector(".logs-dialog").textContent.includes("1500 → 1700")');
  const bounds=await evaluate(`(()=>{const d=document.querySelector('.logs-dialog'),r=d.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:d.scrollWidth>d.clientWidth+1};})()`);assert(bounds.left>=0&&bounds.right<=width+1&&bounds.top>=0&&bounds.bottom<=height+1&&!bounds.overflow,JSON.stringify(bounds));
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:1,y:1,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:1,y:1,button:'left',clickCount:1});assert(await evaluate('!!document.querySelector(".logs-dialog[open]")'),'Backdrop stays open');
  const screenshot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`details-${label}.png`),Buffer.from(screenshot.data,'base64'));await click('document.querySelector(".log-close")');assert(await evaluate('!document.querySelector(".logs-dialog")'));
 }
 assert.deepEqual(errors,[]);assert(requests.filter(q=>q==='/api/system/logs/lease_change/1').length>=3);console.log('Admin navigation, log tabs, pagination, safe details, backdrop and desktop/mobile checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{socket?.close();browser?.kill();server?.close();});

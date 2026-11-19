// Isolated browser smoke tests: built UI + mocked API, no real accounts or messages.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http'),
  { spawn,spawnSync } = require('node:child_process');
const assets = path.resolve(__dirname, '../../../app-ui/dist/app-ui/browser'),
  artifacts = path.resolve(__dirname, '../../artifacts/responsive');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const contactScenario=process.argv.includes('--admin-contact-only')?require('./admin-support-contact-scenario.cjs'):null;
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhV8AAAAASUVORK5CYII=';
let role = 'tenant',
  reads = 0,
  writes = 0;
const now = new Date().toISOString();
let row;
let chatUnread=1,chatMessages=[],chatSends=0;
let chatArchived=false,chatDeleted=false,supportDeleted=false,inboxWrites=0;
const testVideo={id:'11111111-1111-4111-8111-111111111111',name:'visit.mp4',mimeType:'video/mp4',sizeBytes:2000,duration:1};
let videoSends=0;
function reset() {
  videoSends=0;
  chatArchived=chatDeleted=supportDeleted=false;inboxWrites=0;
  chatUnread=1;chatSends=0;chatMessages=[{id:1,sender_id:2,body:'A message from the selected conversation',client_message_id:'incoming',created_at:now,photos:[png],...(process.argv.includes('--media')?{video:testVideo}:{})}];
  row = {
    id: 1,
    reference: 'SUP-ABCDEF1234567890ABCDEF12',
    requester_id: 1,
    requester_name: 'Jamie Tenant',
    requester_role: 'tenant',
    subject: 'Help with my submitted payment',
    category: 'payments',
    status: 'open',
    version: 1,
    unread_count: 1,
    last_message: 'We are reviewing your payment.',
    created_at: now,
    updated_at: now,
    related_label: 'PAY-1234567890ABCDEF12345678 · Room 101',
    messages: [
      {
        id: 1,
        sender_id: 1,
        sender_name: 'Jamie Tenant',
        sender_role: 'tenant',
        body: 'Please help me locate my receipt.',
        internal: false,
        photos: [png],
        created_at: now,
      },
      {
        id: 2,
        sender_id: 4,
        sender_name: 'Admin',
        sender_role: 'admin',
        body: 'We are reviewing your payment.',
        internal: false,
        photos: [],
        created_at: now,
      },
    ],
  };
}
function response(req) {
  if(contactScenario){const result=contactScenario.response(req);if(result!==undefined)return result;}
  const p = new URL(req.url).pathname,
    b = req.postData?.trim().startsWith('{') ? JSON.parse(req.postData) : {};
  if(p==='/api/message-media/support'&&req.method==='POST')return testVideo;
  if(p.startsWith('/api/message-media/')&&req.method==='DELETE')return {};
  if(p==='/api/messages/conversations')return role==='admin'||chatDeleted?[]:[{id:18,contact_id:2,contact_name:role==='owner'?'Alex Tenant':'Alex Owner',contact_role:role==='owner'?'tenant':'owner',unread_count:chatUnread,is_archived:chatArchived,updated_at:now,last_message:chatMessages.at(-1)?.body,last_sender_id:chatMessages.at(-1)?.sender_id}];
  if(p==='/api/messages/conversations/18'&&req.method==='PATCH'){inboxWrites++;chatArchived=b.archived;return {};}
  if(p==='/api/messages/conversations/18'&&req.method==='DELETE'){assert.equal(b.confirmDeletion,true);inboxWrites++;chatDeleted=true;return {};}
  if(p==='/api/support/1/inbox'&&req.method==='PATCH'){assert.equal(b.confirmAction,true);inboxWrites++;row.is_archived=b.archived;return {};}
  if(p==='/api/support/1/inbox'&&req.method==='DELETE'){assert.equal(b.confirmDeletion,true);inboxWrites++;supportDeleted=true;return {};}
  if(p==='/api/messages/conversations/18/messages'&&req.method==='GET'){const after=Number(new URL(req.url).searchParams.get('after')||0);return chatMessages.filter(message=>message.id>after);}
  if(p==='/api/messages/conversations/18/messages'&&req.method==='POST'){chatSends++;const message={id:chatMessages.length+1,sender_id:1,body:b.body,client_message_id:b.clientMessageId,created_at:now,photos:[]};chatMessages.push(message);return message;}
  if(p==='/api/messages/conversations/18/read'){chatUnread=0;return {};}
  if (p === '/api/auth/session' || p === '/api/auth/activity') return {
    accessToken:'synthetic-support-browser-session',
    user:{id:role === 'admin' ? 4 : 1,role,full_name:role === 'admin' ? 'Support Admin' : 'Jamie ' + role,
      email:role + '@example.test',owner_verification_status:'approved',owner_onboarding_required:false,email_verified_at:now},
  };
  if (p === '/api/support/related-records')
    return [{ type: 'payment', id: 1, label: 'PAY-1234567890ABCDEF12345678 · Room 101' }];
  if (p === '/api/support' && req.method === 'GET') return [...(supportDeleted?[]:[{ ...row, messages: undefined }]),...(role==='admin'?Array.from({length:5},(_,i)=>({...row,id:i+2,is_archived:false,reference:'SUP-'+(i+2).toString(16).toUpperCase().padStart(24,'A'),subject:'Older support concern '+(i+2),last_message:'Previous conversation preview',unread_count:0,messages:undefined,updated_at:new Date(Date.parse(now)-(i+1)*60000).toISOString()})):[])];
  if (p === '/api/support' && req.method === 'POST') {
    writes++;
    return { id: 1, reference: row.reference };
  }
  if (p === '/api/support/1' && req.method === 'GET') return row;
  if (p === '/api/support/1/read') {
    reads++;
    row.unread_count = 0;
    return { read: true };
  }
  if (p === '/api/support/1/messages') {
    if(b.videoId){assert.equal(b.videoId,testVideo.id);videoSends++;}
    writes++;
    row.messages.push({
      id: row.messages.length + 1,
      sender_id: role === 'admin' ? 4 : 1,
      sender_name: 'Me',
      sender_role: role,
      body: b.message,
      internal: !!b.internal,
      photos: b.photos || [],
      video: b.videoId ? testVideo : null,
      created_at: now,
    });
    row.version++;
    return { id: row.messages.length };
  }
  if (p === '/api/support/1/status') {
    writes++;
    row.status = b.status;
    row.version++;
    return { id: 1, status: b.status };
  }
  if (p === '/api/notifications')
    return [
      {
        id: 42,
        message: 'New support reply · ' + row.reference,
        createdAt: now,
        read: false,
        tab: 'support',
        target: { type: 'support', recordId: 1 },
      },
    ];
  if (p.endsWith('/revision')) return {};
  if (p.endsWith('/system/permissions')) return [];
  if (p.includes('/messages/')) return [];
  if (p.includes('owner-report') || p.includes('/overview')) return {};
  return [];
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  if(process.argv.includes('--media')){
    const fixture=path.resolve(__dirname,'../../.private/message-browser-video.mp4');fs.mkdirSync(path.dirname(fixture),{recursive:true});
    const generated=spawnSync(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=teal:s=96x64:r=10','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-an',fixture],{windowsHide:true,timeout:15000});
    assert.equal(generated.status,0,'Generate the browser MP4 fixture');
  }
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
        const videoDownload=request.method==='GET'&&new URL(request.url).pathname==='/api/message-media/'+testVideo.id;
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: videoDownload?'video/mp4':'application/json' },
            { name: 'Access-Control-Allow-Origin', value: origin },
            { name: 'Access-Control-Allow-Credentials', value: 'true' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-KALIrent-Session' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, DELETE, OPTIONS' },
          ],
          body: videoDownload?fs.readFileSync(path.resolve(__dirname,'../../.private/message-browser-video.mp4')).toString('base64'):Buffer.from(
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
    async function restoreDesign(selector,label,width){
      await ready(selector);
      assert(await evaluate(`(()=>{const button=document.querySelector('${selector}'),r=button.getBoundingClientRect(),desktop=button.querySelector('.restore-label-desktop'),mobile=button.querySelector('.restore-label-mobile');return button.classList.contains('restore-to-inbox')&&button.querySelector('svg path').getAttribute('d').includes('M12 16v-5')&&getComputedStyle(button).backgroundColor==='rgb(232, 244, 239)'&&getComputedStyle(innerWidth<=600?mobile:desktop).display!=='none'&&getComputedStyle(innerWidth<=600?desktop:mobile).display==='none'&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&button.scrollWidth<=button.clientWidth+1;})()`),'Restore must use the upward-arrow archive icon, teal styling and the correct visible label');
      await check(label+' restore design '+width);
      if(label!=='admin')assert(await evaluate(`(()=>{const button=document.querySelector('${selector}'),heading=button.closest('.chat-thread-heading');return heading.querySelector('.chat-contact-heading small').getBoundingClientRect().height<38&&heading.querySelector('.chat-contact-heading').getBoundingClientRect().width>=60;})()`),'Restore must leave readable space for the contact name and role');
      const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${label}-restore-inbox-${width}.png`),Buffer.from(shot.data,'base64'));
    }
    async function compactComposer(selector,label,width){
      const state=await evaluate(`(()=>{const root=document.querySelector('${selector}'),row=root.querySelector('.media-composer-row'),upload=root.querySelector('.media-attach-button').getBoundingClientRect(),field=root.querySelector('textarea').getBoundingClientRect(),send=root.querySelector('[messageSend]').getBoundingClientRect();return {height:row.getBoundingClientRect().height,aligned:Math.abs(upload.top+upload.height/2-field.top-field.height/2)<2&&Math.abs(send.top+send.height/2-field.top-field.height/2)<2,ordered:upload.right<=field.left&&field.right<=send.left,previewHidden:getComputedStyle(root.querySelector('.media-preview-area')).display==='none'};})()`);
      assert(state.aligned&&state.ordered&&state.height<=52&&state.previewHidden,'Compact composer should be one row without empty preview space: '+label+' '+width+' '+JSON.stringify(state));
      await evaluate(`(()=>{const button=document.querySelector('${selector} .media-help-button');button.focus();button.click();})()`);await wait(60);
      assert(await evaluate(`(()=>{const panel=document.querySelector('${selector} [popover]'),r=panel.getBoundingClientRect();return panel.matches(':popover-open')&&panel.textContent.includes('Optimized automatically')&&panel.textContent.includes('20 MB')&&r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;})()`),'Upload help should open inside viewport: '+label+' '+width);
      if(width===390){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`compact-composer-${label}-help.png`),Buffer.from(shot.data,'base64'));}
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});await wait(70);
      assert(await evaluate(`!!document.querySelector('${selector}')&&!document.querySelector('${selector} [popover]').matches(':popover-open')&&!document.querySelector('.editor-confirmation[open]')`),'Escape should close upload help and keep the conversation: '+label+' '+width);
      await check(label+' compact composer '+width);
      if(width===390||width===320){const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`compact-composer-${label}-${width}.png`),Buffer.from(shot.data,'base64'));}
    }
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*' }] });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: origin });
    await ready('app-root');
    if(contactScenario){
      count+=await contactScenario.run({send,evaluate,ready,check,input,origin,setRole:value=>{role=value;},screenshot:async name=>{const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,name+'.png'),Buffer.from(shot.data,'base64'));}});
      assert.deepEqual(errors,[]);console.log('PASS '+count+' admin support contact checks');return;
    }
    for (const width of (process.argv.includes('--phone-media-only')?[390]:process.argv.includes('--restore-layout-only')?[1440,390,320]:[1440, 1024, 768, 390, 320]))
      for (const current of ['tenant', 'owner', 'admin']) {
        role = current;
        reset();
        const requesterRole=current==='owner'?'owner':'tenant';
        row.messages[0].sender_role=requesterRole;
        for(let i=3;i<=20;i++)row.messages.push({
          id:i,sender_id:i%2?1:4,sender_name:i%2?'Jamie '+requesterRole:'Admin',
          sender_role:i%2?requesterRole:'admin',body:i===20?'Newest support reply':('Conversation update '+i+'. ').repeat(9),
          internal:false,photos:i===20?[png]:[],created_at:now,
        });
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height: width < 500 ? 740 : 900,
          deviceScaleFactor: 1,
          mobile: width < 500,
        });
        const user = {
          id: role === 'admin' ? 4 : 1,
          role,
          full_name: role === 'admin' ? 'Support Admin' : 'Jamie ' + role,
          email: role + '@example.test',
          owner_verification_status: 'approved',
          owner_onboarding_required: false,
        };
        await evaluate(
          `localStorage.clear();sessionStorage.clear();localStorage.setItem('bhms_token','support-layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});`,
        );
        await send('Page.navigate', { url: origin + '/dashboard?tab=' + (current === 'admin' ? 'overview' : 'support') });
        if (current === 'admin') {
          await ready('[aria-label^="Open support messages, 1 unread"]');
          const before=reads;
          await evaluate(`document.querySelector('[aria-label^="Open support messages"]').click()`);
          await ready('.toolbar-support-preview');await wait(100);
          assert.equal(reads,before,'Opening the support preview must not mark messages read');
          assert.equal(await evaluate(`document.querySelector('#dashboard-navigation .nav-support .users-nav-badge')?.textContent.trim()`),'1','Support sidebar and header must share the unread count');
          assert(await evaluate(`(()=>{const p=document.querySelector('.toolbar-panel'),r=p.getBoundingClientRect();return p.querySelector('h2').textContent==='Support messages'&&p.textContent.includes('Jamie Tenant')&&p.textContent.includes('Help with my submitted payment')&&p.querySelector('time')&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&p.scrollWidth<=p.clientWidth+1;})()`),'Support preview must show the correct request and fit the viewport');
          assert(await evaluate(`(()=>{const panel=document.querySelector('.toolbar-support-panel'),list=panel.querySelector('.toolbar-support-list'),all=panel.querySelector('.toolbar-support-all'),r=all.getBoundingClientRect();return list.querySelectorAll('.toolbar-support-preview').length===5&&list.scrollHeight>list.clientHeight&&r.bottom<=panel.getBoundingClientRect().bottom&&r.top>=panel.getBoundingClientRect().top;})()`),'Five recent previews must scroll with View all kept visible');
          assert(await evaluate(`Array.from(document.querySelectorAll('.toolbar-support-preview')).every(button=>button.querySelector('time').getBoundingClientRect().bottom<=button.getBoundingClientRect().bottom-5)`),'Support previews must not compress or clip message timestamps');
          const preview=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`admin-support-preview-${width}.png`),Buffer.from(preview.data,'base64'));count++;
          const originalUrl=await evaluate('location.href');
          await evaluate(`document.querySelector('.toolbar-support-preview').click()`);await ready('.support-thread[open]');
          await ready('[aria-label^="Open support messages, 0 unread"]');
          assert.equal(await evaluate('location.href'),originalUrl,'A support preview must open over the current tab without navigation');
          assert(await evaluate(`!document.querySelector('.support-workspace')&&!!document.querySelector('.admin-overview')||!document.querySelector('.support-workspace')`),'Popup mode must not render a second support workspace');
          assert(reads>before,'Opening the displayed support conversation must acknowledge its messages');
          assert(await evaluate(`document.querySelector('.support-thread').textContent.includes('Help with my submitted payment')&&!document.querySelector('[aria-label^="Open support messages"] .toolbar-message-count')&&!document.querySelector('#dashboard-navigation .nav-support .users-nav-badge')`),'The matching thread must open and clear its shared unread badge');count++;
          await check('admin support popup '+width);
          const popup=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`admin-support-popup-${width}.png`),Buffer.from(popup.data,'base64'));
          await evaluate(`document.querySelector('.support-thread .support-x').click()`);await wait(80);
          assert.equal(await evaluate('location.href'),originalUrl);
          assert(await evaluate(`document.activeElement===document.querySelector('[aria-label^="Open support messages"]')`),'Closing support must return focus to the header messages button');
          const acknowledged=reads;
          await evaluate(`document.querySelector('[aria-label^="Open support messages"]').click()`);await ready('.toolbar-support-all');
          await evaluate(`document.querySelector('.toolbar-support-all').click()`);await ready('.support-record-open');
          assert.equal(reads,acknowledged,'View all support requests must not mark additional conversations read');
          assert(await evaluate(`!document.querySelector('.support-thread[open]')&&location.search.includes('tab=support')`));
        }
        await ready('.support-record-open');
        if(current!=='admin'){
          const originalUrl=await evaluate('location.href');
          await evaluate(`document.querySelector('[aria-label="Open messages"]').click()`);await ready('.toolbar-chat-preview');
          await evaluate(`document.querySelector('.toolbar-chat-preview').click()`);await ready('.conversation-popup[open] .message-bubble');await wait(120);
          assert.equal(await evaluate('location.href'),originalUrl,'Header chat must keep the current dashboard tab');
          assert(await evaluate(`document.querySelector('.conversation-popup .message-bubble').textContent.includes('selected conversation')&&!document.querySelector('.conversation-popup .chat-inbox')`));
          await check(current+' single-message popup '+width);
          await compactComposer('.conversation-popup .compact-media',current+'-chat',width);
          if(process.argv.includes('--media')){
            await ready('.conversation-popup app-message-video-player video');
            assert(await evaluate(`(()=>{const video=document.querySelector('.conversation-popup app-message-video-player video'),row=video.closest('.message-row').getBoundingClientRect(),r=video.getBoundingClientRect();return video.controls&&!video.autoplay&&r.width>=Math.min(220,row.width*.7)&&!document.querySelector('.conversation-popup .video-play');})()`),'Message video should be visible inline at a readable width: '+current+' '+width);
          }
          const screenshot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${current}-conversation-popup-${width}.png`),Buffer.from(screenshot.data,'base64'));
          await input('.conversation-popup textarea','A reply from the popup');
          await evaluate(`document.querySelector('.conversation-popup .send-message').click()`);await wait(180);
          assert.equal(chatSends,1);assert.equal(await evaluate('location.href'),originalUrl);
          assert(await evaluate(`document.querySelector('.conversation-popup').textContent.includes('A reply from the popup')`));
          await input('.conversation-popup textarea','Keep this unsent draft');await evaluate(`document.querySelector('.conversation-popup .chat-close').click()`);await ready('.editor-confirmation[open]');
          await evaluate(`document.querySelector('.editor-keep-editing').click()`);await wait(80);assert.equal(await evaluate(`document.querySelector('.conversation-popup textarea').value`),'Keep this unsent draft');
          await evaluate(`document.querySelector('.conversation-popup .chat-close').click()`);await ready('.editor-confirmation[open]');await evaluate(`document.querySelector('.editor-confirm-action').click()`);await wait(100);
          assert(await evaluate(`!document.querySelector('.conversation-popup')&&document.activeElement===document.querySelector('[aria-label="Open messages"]')`));
          assert.equal(await evaluate('location.href'),originalUrl);count++;
        }
        assert.equal(await evaluate(`document.querySelector('#support-title').textContent.trim()`), current === 'admin' ? 'Support inbox' : 'KALIrent Support');
        assert(await evaluate(`(()=>{const buttons=[...document.querySelectorAll('#dashboard-navigation .nav-item')];return buttons.at(-1).classList.contains('nav-support')&&!!buttons.at(-1).querySelector('svg');})()`), 'Support must be the last sidebar item with a headset icon');
        if (current === 'tenant') assert(await evaluate(`document.querySelectorAll('#dashboard-navigation .nav-item')[document.querySelectorAll('#dashboard-navigation .nav-item').length-2].textContent.includes('Browse rooms')`));
        await check(current + ' list ' + width);
        if (current === 'admin') {
          const layout = await evaluate(`(()=>{
            const box=s=>document.querySelector(s).getBoundingClientRect();
            const workspace=box('.admin-support-workspace'),header=box('.support-header'),tools=box('.support-tools'),records=box('.support-records'),row=box('.support-record-open');
            return {headerHeight:header.height,toolsTop:tools.top,headerTop:header.top,listOffset:records.top-workspace.top,rowHeight:row.height};
          })()`);
          assert(layout.headerHeight <= 55 && Math.abs(layout.toolsTop-layout.headerTop) <= 6, 'Admin title and tools should share one row at '+width);
          assert(layout.listOffset <= 145, 'Admin records should start below a compact header at '+width+': '+layout.listOffset);
          if(width<=850) assert(layout.rowHeight<=116, 'Admin request rows should stay compact at '+width+': '+layout.rowHeight);
          if ([1440,390,320].includes(width)) {
            const shot=await send('Page.captureScreenshot',{format:'png'});
            fs.writeFileSync(path.join(artifacts,`admin-support-compact-${width}.png`),Buffer.from(shot.data,'base64'));
          }
          count++;
        }
        const anchor = await evaluate(
          `(()=>{const r=document.querySelector('app-customer-support .filter-search-button').getBoundingClientRect();return {x:r.x,y:r.y};})()`,
        );
        await evaluate(
          `document.querySelector('app-customer-support .filter-search-button').click()`,
        );
        await ready('app-customer-support .filter-inline-input');
        if(current==='admin') {
          const field=await evaluate(`(()=>{const input=document.querySelector('app-customer-support .filter-inline-input'),r=input.getBoundingClientRect(),header=document.querySelector('.support-header').getBoundingClientRect();return {width:r.width,left:r.left,right:r.right,headerLeft:header.left,headerRight:header.right,focused:document.activeElement===input};})()`);
          assert(field.width>=160, 'Support search must expand to a usable width at '+width+': '+field.width);
          assert(field.left>=field.headerLeft-1&&field.right<=field.headerRight+1, 'Support search must stay inside the header at '+width);
          assert(field.focused, 'Expanded Support search should receive focus at '+width);
          if([1440,390,320].includes(width)) {
            const shot=await send('Page.captureScreenshot',{format:'png'});
            fs.writeFileSync(path.join(artifacts,`admin-support-search-${width}.png`),Buffer.from(shot.data,'base64'));
          }
          count++;
        }
        const moved = await evaluate(
          `(()=>{const r=document.querySelector('app-customer-support .filter-search-button').getBoundingClientRect();return Math.abs(r.x-${anchor.x})+Math.abs(r.y-${anchor.y});})()`,
        );
        assert(moved <= 1, 'Search icon moved ' + current + ' ' + width);
        await input('app-customer-support .filter-inline-input', 'no match');
        assert.equal(await evaluate(`document.querySelectorAll('.support-record-open').length`), 0);
        await input('app-customer-support .filter-inline-input', '');
        await evaluate(
          `document.querySelector('app-customer-support .filter-search-button').click();document.querySelector('app-customer-support .filter-summary').click()`,
        );
        await ready('app-customer-support .filter-panel[role=dialog]');
        assert.equal(
          await evaluate(
            `document.querySelectorAll('app-customer-support .filter-panel input[type=search]').length`,
          ),
          0,
        );
        await check(current + ' filters ' + width);
        await evaluate(`document.querySelector('app-customer-support .filter-close').click()`);
        await evaluate(`document.querySelector('.support-record-open').click()`);
        await ready('.support-thread[open]');
        await wait(100);
        assert(await evaluate(`(()=>{const e=document.querySelector('.support-thread-body');return e.scrollHeight>e.clientHeight&&e.scrollHeight-e.scrollTop-e.clientHeight<3;})()`),'Open conversation must scroll to newest message: '+current+' '+width);
        assert(await evaluate(`(()=>{const thread=document.querySelector('.support-timeline').getBoundingClientRect(),bubbles=[...document.querySelectorAll('.support-message')];return bubbles.every((bubble,index)=>{const own=${current === 'admin'}?index%2===1:index%2===0,rect=bubble.getBoundingClientRect();return bubble.classList.contains('support-message-own')===own&&(own?Math.abs(rect.right-thread.right)<2:Math.abs(rect.left-thread.left)<2);});})()`),'Sent messages must align right and received messages left for the current viewer: '+current+' '+width);
        await check(current + ' thread ' + width);
        await compactComposer('.support-thread .compact-media',current+'-support',width);
        assert(await evaluate(`(()=>{const button=document.querySelector('.support-thread .media-attach-button'),input=document.querySelector('.support-thread .message-media-input');return document.querySelectorAll('.support-thread .media-attach-button').length===1&&!!button.querySelector('img')&&input.multiple&&input.accept.includes('image/jpeg')&&input.accept.includes('video/mp4')&&!document.querySelector('.support-thread .support-upload');})()`),'Support should have one photo/video icon picker for '+current+' '+width);
        assert(await evaluate(`document.querySelector('.support-thread .media-attach-button img').decode().then(()=>document.querySelector('.support-thread .media-attach-button img').naturalWidth>0)`),'Attachment icon must load');
        if(process.argv.includes('--media')&&width===390&&current==='admin'){
          await evaluate(`(()=>{const input=document.querySelector('.support-thread .message-media-input'),files=new DataTransfer();files.items.add(new File([new Uint8Array(10*1024*1024+1)],'large.png',{type:'image/png'}));input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
          await ready('.support-thread .video-error');assert(await evaluate(`document.querySelector('.support-thread .video-error').textContent.includes('10 MB')`));
          await evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;const data=canvas.toDataURL('image/png').split(',')[1],files=new DataTransfer();files.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'room.png',{type:'image/png'}));const input=document.querySelector('.support-thread .message-media-input');input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
          await ready('.support-thread .support-photo-list img');assert.equal(await evaluate(`document.querySelectorAll('.support-thread .support-photo-list img').length`),1);
          await evaluate(`document.querySelector('.support-thread .support-photo-list .support-remove').click()`);
          const bytes=fs.readFileSync(path.resolve(__dirname,'../../.private/message-browser-video.mp4')).toString('base64');
          await evaluate(`(()=>{const input=document.querySelector('.support-thread app-message-video-upload input'),files=new DataTransfer();files.items.add(new File([Uint8Array.from(atob('${bytes}'),c=>c.charCodeAt(0))],'visit.mp4',{type:'video/mp4'}));input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
          await ready('.support-thread .video-selected video');await check('support video preview '+width);
          assert(await evaluate(`document.querySelector('.support-thread .video-selected video').controls`));
          await input('#support-reply','A video showing the concern');await evaluate(`document.querySelector('.support-thread .support-reply-composer .support-primary').click()`);
          await ready('.support-thread app-message-video-player video');assert.equal(videoSends,1);
          assert(await evaluate(`new Promise(resolve=>{const video=document.querySelector('.support-thread app-message-video-player video');if(video.readyState>=1)return resolve(video.controls&&video.duration>0&&video.duration<=30);video.onloadedmetadata=()=>resolve(video.controls&&video.duration>0&&video.duration<=30);setTimeout(()=>resolve(false),4000);})`),'Uploaded video should play with controls');
          assert(await evaluate(`new Promise(resolve=>{const start=Date.now();const check=()=>{const video=document.querySelector('.support-thread app-message-video-player video');if(video.readyState>=2&&!video.seeking)return resolve(true);if(Date.now()-start>4000)return resolve(false);setTimeout(check,50);};check();})`),'Inline video should decode a visible frame without waiting for Play');
          assert(await evaluate(`(()=>{const video=document.querySelector('.support-thread app-message-video-player video');return video.getBoundingClientRect().width>=220&&!video.autoplay&&!document.querySelector('.support-thread .video-play');})()`),'Support should show a full inline video rather than a collapsed Play button');
          await check('support video playback '+width);count++;
          const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,'admin-support-video-'+width+'.png'),Buffer.from(shot.data,'base64'));
        }
        await evaluate(`[...document.querySelectorAll('.support-message-photos button')].at(-1).click()`);
        await ready('.room-photo-viewer[open]');
        await check(current + ' photo ' + width);
        await evaluate(`document.querySelector('.photo-viewer-close').click()`);
        if (width === 390 || width === 1440) {
          const shot = await send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(
            path.join(artifacts, `support-${current}-thread-${width}.png`),
            Buffer.from(shot.data, 'base64'),
          );
        }
        if (current === 'admin') {
          await input('#support-reply', 'Checking the payment audit.');
          await evaluate(
            `document.querySelector('.support-composer input[type=checkbox]').click();document.querySelector('.support-reply-composer .support-primary').click()`,
          );
          await wait(350);
          await ready('.support-private');
          await evaluate(`document.querySelectorAll('.support-admin-actions button')[1].click()`);
          await ready('.editor-confirmation[open]');
          await check('resolve confirmation ' + width);
          await evaluate(`document.querySelector('.editor-confirm-action').click()`);
          await wait(300);
          await ready('.support-resolved');
        } else {
          await input('#support-reply', 'Thank you, please check this receipt.');
          await evaluate(
            `document.querySelector('.support-reply-composer .support-primary').click()`,
          );
          await wait(300);
          assert.equal(await evaluate(`document.querySelector('#support-reply').value`), '');
        }
        await evaluate(`document.querySelector('.support-thread .support-x').click()`);
        await wait(80);
        assert.equal(await evaluate(`!!document.querySelector('.support-thread')`), false);
        if (current !== 'admin') {
          await evaluate(`document.querySelector('.support-header .support-primary').click()`);
          await ready('.support-create[open]');
          assert.equal(await evaluate(`document.querySelector('.support-recipient strong').textContent.trim()`), 'KALIrent Support Team');
          await check('create ' + current + ' ' + width);
          await input('[name=subject]', 'My test support request');
          await input('[name=category]', 'payments');
          await input('[name=message]', 'Please help me understand this charge.');
          await evaluate(`document.querySelector('.support-create .support-x').click()`);
          await ready('.editor-confirmation[open]');
          await check('discard ' + current + ' ' + width);
          await evaluate(`document.querySelector('.editor-keep-editing').click()`);
          assert.equal(
            await evaluate(`document.querySelector('[name=subject]').value`),
            'My test support request',
          );
          await evaluate(`document.querySelector('.support-create .support-x').click()`);
          await ready('.editor-confirmation[open]');
          await evaluate(`document.querySelector('.editor-confirm-action').click()`);
          await wait(80);
          assert.equal(await evaluate(`!!document.querySelector('.support-create')`), false);
          await evaluate(`document.querySelector('.support-header .support-primary').click()`);
          await ready('.support-create[open]');
          assert.equal(await evaluate(`document.querySelector('[name=subject]').value`), '');
          await evaluate(`document.querySelector('.support-create .support-x').click()`);
        }
        const action=process.argv.includes('--restore-layout-only')?'archive':width>=768?'archive':'delete';
        const pageBeforeAction=await evaluate('location.href');
        const actionCount=inboxWrites;
        const isSupport=current==='admin';
        await evaluate(`document.querySelector('${isSupport?'[aria-label^="Open support messages"]':'[aria-label="Open messages"]'}').click()`);
        await ready(isSupport?'.toolbar-support-preview':'.toolbar-chat-preview');
        await evaluate(`document.querySelector('${isSupport?'.toolbar-support-preview':'.toolbar-chat-preview'}').click()`);
        await ready(isSupport?'.support-thread[open]':'.conversation-popup[open]');
        const actionSelector=isSupport?(action==='archive'?'.support-archive-action':'.support-delete-action'):(action==='archive'?'.conversation-popup [aria-label="Archive conversation"]':'.conversation-popup [aria-label="Delete conversation"]');
        await evaluate(`document.querySelector('${actionSelector}').click()`);await ready(action==='delete'&&!isSupport?'.conversation-delete-dialog[open]':'.action-confirmation[open]');
        assert.equal(inboxWrites,actionCount,'Opening an inbox action confirmation must not change data');
        await check(current+' '+action+' confirmation '+width);
        const confirmShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(artifacts,`${current}-${action}-conversation-confirm-${width}.png`),Buffer.from(confirmShot.data,'base64'));
        await evaluate(`document.querySelector('${action==='delete'&&!isSupport?'.keep-conversation':'.action-cancel'}').click()`);await wait(80);assert.equal(inboxWrites,actionCount,'Cancelling must not change the conversation');
        await evaluate(`document.querySelector('${actionSelector}').click()`);await ready(action==='delete'&&!isSupport?'.conversation-delete-dialog[open]':'.action-confirmation[open]');
        await evaluate(`document.querySelector('${action==='delete'&&!isSupport?'.confirm-delete-chat':'.action-confirm'}').click()`);await wait(180);
        assert.equal(inboxWrites,actionCount+1,'Confirmation must change only the selected conversation once');
        assert.equal(await evaluate('location.href'),pageBeforeAction,'Inbox actions from a popup must keep the current tab');
        assert(await evaluate(`!document.querySelector('.conversation-popup,.support-thread[open]')`),'Successful inbox actions must close the single conversation');
        if(isSupport&&action==='archive'){
          await evaluate(`document.querySelector('.support-inbox-folders button:last-child').click()`);await ready('.support-record-open');
          assert.equal(await evaluate(`document.querySelectorAll('.support-record-open').length`),1,'Archived must contain only the archived support request');
          await evaluate(`document.querySelector('.support-record-open').click()`);await ready('[aria-label="Move support conversation to inbox"]');await restoreDesign('[aria-label="Move support conversation to inbox"]','admin',width);await evaluate(`document.querySelector('[aria-label="Move support conversation to inbox"]').click()`);await ready('.action-confirmation[open]');await evaluate(`document.querySelector('.action-confirm').click()`);await wait(120);assert.equal(row.is_archived,false,'Archived support conversations must be restorable');
        }
        if(!isSupport&&action==='archive'&&process.argv.includes('--restore-layout-only')){
          await send('Page.navigate',{url:origin+'/dashboard?tab=messages'});await ready('.inbox-views');await evaluate(`document.querySelector('.inbox-views button:last-child').click()`);await ready('.conversation-item');await evaluate(`document.querySelector('.conversation-item').click()`);await ready('[aria-label="Move conversation to inbox"]');await restoreDesign('[aria-label="Move conversation to inbox"]',current,width);await evaluate(`document.querySelector('[aria-label="Move conversation to inbox"]').click()`);await ready('.action-confirmation[open]');await evaluate(`document.querySelector('.action-confirm').click()`);await wait(120);assert.equal(chatArchived,false);
        }
        console.log('PASS support ' + current + ' ' + width);
      }
    assert(reads > 0 && writes > 0);
    assert.deepEqual(errors, []);
    console.log(
      'PASS ' +
        count +
        ' support responsive checks; notifications, search/filter, screenshots, replies, notes, resolution and draft handling.',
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

// Real production Angular UI against mocked APIs; never touches the database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { browserDriver } = require('./browser-driver.cjs');
const token = 'b'.repeat(43);
const invite = { id: '11111111-1111-4111-8111-111111111111', email: 'manager@example.test', property_id: 8,
  name: 'River House', owner_name: 'Property Owner', permissions: ['rooms','messages'], expires_at: new Date(Date.now()+86400000).toISOString(), access_expires_at: null };
const owner = { id: 1, email: 'owner@example.test', role: 'owner', full_name: 'Property Owner', owner_verification_status: 'approved', email_verified_at: new Date().toISOString() };
const manager = { ...owner, id: 2, email: invite.email, full_name: 'Invited Manager', account_type: 'manager' };
const tenant = { ...manager, role: 'tenant' };
const app = express(), assets = path.resolve('../app-ui/dist/app-ui/browser'), output = path.resolve('artifacts/manager-invitation');
fs.mkdirSync(output,{recursive:true});
let current = null, writes = [], requests = [], driver, server, multipleProperties = false;
let roomDescription = 'Original room description', roomEdits = [], roomSaveAttempts = 0;
let fullRoomAccess = false, fullRoomUpdate;
let leaseViewAccess = false, leaseCreateAccess = false, leaseCreated;
app.use(express.json());
app.use('/api', (req,res) => {
  requests.push(req.path);
  if (req.path === '/auth/session') return current ? res.json({user:current,accessToken:'browser-fixture'}) : res.status(401).json({message:'Sign in'});
  if (req.path === '/auth/login') { current = manager; return res.json({user:manager,accessToken:'browser-fixture'}); }
  if (req.path === '/auth/logout') { current = null; return res.json({message:'Signed out'}); }
  if (req.path === '/support' || req.path === '/support/related-records') return res.json([]);
  if (req.path === '/auth/owner-onboarding') {
    return res.json({
      user: current,
      status: current.owner_application_status,
      applicantType: 'manager',
      version: 0,
      reason: '',
      documents: [],
      history: [],
    });
  }
  if (req.path === '/property-team/invitations/preview') return req.body.token===token ? res.json(invite) : res.status(409).json({message:'Invalid invitation'});
  if (req.path === '/property-team/invitations/accept') { assert.equal(current.email,invite.email); assert.equal(req.body.token,token); writes.push('accepted'); return res.json({propertyId:8}); }
  if (req.path === '/property-team/capabilities') return res.json(require('../../src/features/property-team/access').capabilities);
  if (req.path === '/property-team/invitations/pending') return res.json([]);
  if (req.path === '/property-team/properties') return res.json([
    {id:8,name:invite.name,owner_name:invite.owner_name,relationship:'manager',permissions:[
      'visits','rooms','edit_rooms','messages', ...(fullRoomAccess ? ['edit_rooms_full'] : []),
      ...(leaseViewAccess ? ['leases'] : []), ...(leaseCreateAccess ? ['create_leases'] : []),
    ]},
    ...(current?.id === owner.id ? [{id:7,name:'Owner House',owner_name:owner.full_name,relationship:'owner',permissions:['rooms','bookings','messages']}] : []),
    ...(multipleProperties ? [{id:9,name:'Garden House',owner_name:'Second Owner',relationship:'manager',permissions:['rooms']}] : []),
  ]);
  if (req.path === '/property-team/7/team') return res.json({members:[{
    id:1, full_name:manager.full_name, email:manager.email, active:true, permissions:['rooms','edit_rooms_full'],
  }],invitations:[],events:[
    {id:2,action:'booking_accepted',actor_name:manager.full_name,record_reference:'Booking 101',created_at:'2026-12-15T11:30:00Z'},
    {id:1,action:'manager_invited',actor_name:owner.full_name,invited_email:manager.email,created_at:'2026-12-15T10:00:00Z',
      details:{permissions:['rooms'],expiresAt:null}},
  ]});
  if (req.path === '/property-team/7/threads') return res.json([{id:1,tenant_name:'Shared conversation',updated_at:'2026-12-15T08:00:00Z'}]);
  if (req.path === '/property-team/9/overview') return res.json({});
  if (req.path === '/property-team/8/overview') return res.json({visits:1});
  if (req.path === '/property-team/8/records/leases') return res.json({ records: leaseCreated ? [leaseCreated] : [], hasMore: false });
  if (req.path === '/leases/properties/8/rooms') {
    assert(leaseCreateAccess);
    return res.json({
      property: {id:8, name:invite.name, status:'approved', rules:'Quiet hours start at 10 PM.'},
      rooms: [{id:1, boarding_house_id:8, boarding_house_name:invite.name, room_number:'101', room_type:'bedspace',
        capacity:5, available_slots:3, monthly_rate:1500, status:'available'}],
    });
  }
  if (req.method === 'POST' && req.path === '/leases' && req.query.propertyId === '8') {
    assert(leaseCreateAccess);
    assert.equal(req.body.roomId, 1);
    assert.equal(req.body.tenantEmail, 'lease-tenant@example.test');
    assert.equal(req.body.monthlyRate, 1500);
    assert.equal(req.body.termsConfirmed, true);
    leaseCreated = {id:1, room_number:'101', boarding_house_name:invite.name, status:'active', start_date:req.body.startDate};
    return res.status(201).json(leaseCreated);
  }
  if (req.path === '/property-team/8/records/visits') {
    assert.equal(req.query.filter, 'overview');
    return res.json({ records:[{ id:4, room_number:'101', tenant_name:'Test Tenant', status:'approved', confirmed_visit_date:'2026-12-15', confirmed_visit_time:'09:15:00' }], hasMore:false });
  }
  if (req.path === '/property-team/8/records/rooms') {
    const secondPage = req.query.page === '2';
    const records = Array.from({ length: secondPage ? 3 : 50 }, (_, index) => ({
      id: (secondPage ? 51 : 1) + index, room_number: (secondPage ? 151 : 101) + index,
      room_type: 'bedspace', status: 'available', is_public: index % 2 === 0, capacity: 5,
      available_slots: index === 0 ? 3 : 5, monthly_rate: 1000, deposit_months: 0,
      image_urls: index === 0 ? ['/uploads/room/manager-preview.png'] : [], description: roomDescription,
    }));
    return res.json({ records, hasMore: !secondPage });
  }
  if (req.method === 'PUT' && req.path === '/rooms/1' && req.query.delegated === '1') {
    assert(fullRoomAccess);
    fullRoomUpdate = req.body;
    return res.json({id:1,room_number:'101',monthly_rate:req.body.monthlyRate});
  }
  if (req.method === 'PATCH' && req.path === '/property-team/8/rooms/51') {
    if (++roomSaveAttempts === 1) return res.status(503).json({message:'Try saving again.'});
    roomEdits.push(req.body);
    roomDescription = req.body.description;
    return res.json({message:'Changes saved.'});
  }
  res.status(404).json({message:'Unexpected test request: '+req.path});
});
app.get('/uploads/room/manager-preview.png', (_req, res) => {
  res.type('png').send(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGmEAAAAASUVORK5CYII=', 'base64'));
});
app.use(express.static(assets));
app.get('/{*path}',(_req,res)=>res.sendFile(path.join(assets,'index.html')));
async function screenshot(name) { const image = await driver.send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(image.data,'base64')); }
async function fits() { assert(await driver.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'No horizontal overflow'); }
async function invitationFits() {
  const sizes = await driver.evaluate(`(() => {
    const page = document.querySelector('.invitation-page');
    const actions = [...page.querySelectorAll('.decision-actions .button, .access-trigger')];
    return {
      documentFits: document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth,
      usesViewport: Math.abs(page.getBoundingClientRect().height - innerHeight) < 1,
      actionsVisible: actions.every(action => {
        const rect = action.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight + 1 && rect.left >= 0 && rect.right <= innerWidth + 1;
      }),
    };
  })()`);
  assert.deepEqual(sizes, { documentFits: true, usesViewport: true, actionsVisible: true });
}
async function desktopVerificationFits() {
  const sizes = await driver.evaluate(`(() => {
    const page = document.querySelector('.manager-setup');
    const footer = document.querySelector('.verification-bottom').getBoundingClientRect();
    return {
      pageFits: document.documentElement.scrollHeight <= innerHeight + 1,
      usesViewport: Math.abs(page.getBoundingClientRect().height - innerHeight) < 1,
      footerVisible: footer.top >= 0 && footer.bottom <= innerHeight + 1,
    };
  })()`);
  assert.deepEqual(sizes, { pageFits: true, usesViewport: true, footerVisible: true });
  await fits();
}
async function run() {
  const checks=[];
  try {
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    const origin='http://kalirent.test:'+server.address().port;
    driver=await browserDriver({secureOrigin:origin});
    for (const width of [1440,390]) {
      roomDescription = 'Original room description';
      roomEdits = [];
      roomSaveAttempts = 0;
      await driver.send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:900,deviceScaleFactor:1,mobile:width===390});
      current=owner;
      await driver.navigate(origin+'/property-team');
      await driver.ready('.owner-team-scope .team-messages-shortcut');
      assert.equal(await driver.evaluate('document.querySelector(".heading h1").textContent.trim()'),'Team & access');
      assert.equal(await driver.evaluate('document.querySelector(".tabs")'),null);
      await driver.click('.history summary');
      await driver.ready('.team-activity-row:first-of-type');
      await driver.evaluate('document.querySelector(".team-activity-row:first-of-type").focus()');
      await driver.click('.team-activity-row:first-of-type');
      await driver.ready('.team-activity-dialog[open]');
      const activity = await driver.evaluate('document.querySelector(".team-activity-dialog").innerText');
      for (const detail of ['Booking accepted', 'Booking 101', manager.full_name, 'Owner House', '7:30 PM PHT']) assert(activity.includes(detail), activity);
      await driver.send('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await driver.send('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await driver.ready('.team-activity-row:first-of-type:focus');
      assert.equal(await driver.evaluate('document.querySelector(".team-activity-dialog[open]")'), null);
      await driver.click('.team-activity-row:last-of-type');
      await driver.ready('.team-activity-dialog[open] #activity-permissions');
      const inviteActivity = await driver.evaluate('document.querySelector(".team-activity-dialog").innerText');
      for (const detail of [manager.email, 'View rooms', 'No expiry']) assert(inviteActivity.includes(detail), inviteActivity);
      await driver.click('.team-activity-dialog[open] .dialog-actions button');
      checks.push(width+': Owners can open and close booking and invitation activity details');
      await driver.click('.panel .section-head button.primary');
      await driver.ready('app-property-team > dialog[open] #invite-email');
      assert.deepEqual(await driver.evaluate(`Array.from(document.querySelectorAll('.permission-group'), group => [
        group.querySelector('legend').textContent.trim(), group.querySelectorAll('input').length
      ])`), [['Rooms',3],['Bookings',2],['Visits',2],['Maintenance',2],['Leases & payments',3],['Messages & reviews',2]]);
      assert.equal(await driver.evaluate(`getComputedStyle(document.querySelector('.permissions')).gridTemplateColumns.split(' ').length`), width === 390 ? 1 : 2);
      assert(await driver.evaluate(`(() => {
        const dialog = document.querySelector('app-property-team > dialog[open]');
        const body = dialog.querySelector('.dialog-body');
        return body.scrollWidth <= body.clientWidth && dialog.querySelector('.dialog-actions').getBoundingClientRect().bottom <= innerHeight;
      })()`));
      assert(await driver.evaluate(`document.querySelector('.permission-group input[aria-describedby="full-room-editing-help"]').checked === false`));
      assert.deepEqual(await driver.evaluate(`(() => {
        const list = [...document.querySelectorAll('.permission-option')];
        const checkbox = text => list.find(label => label.innerText.trim() === text).querySelector('input');
        const create = checkbox('Create leases');
        const view = checkbox('View lease summaries');
        const initial = create.checked;
        create.click();
        return [initial, create.checked];
      })()`), [false, true]);
      await driver.ready('.permission-group input:checked');
      assert(await driver.evaluate(`Array.from(document.querySelectorAll('.permission-option')).find(label => label.innerText.trim() === 'View lease summaries').querySelector('input').checked`));
      await driver.click('app-property-team > dialog[open] .dialog-head .close');
      await driver.click('.panel .member button:first-of-type');
      await driver.ready('.permission-group input[aria-describedby="full-room-editing-help"]:checked');
      await driver.click('app-property-team > dialog[open] .dialog-head .close');
      checks.push(width+': Permission groups fit the invitation and display saved manager selections');
      await driver.click('.team-messages-shortcut');
      await driver.ready('.team-chat .thread-list button');
      assert.equal(await driver.evaluate('document.querySelector(".team-messages-shortcut").textContent.trim()'),'Back to Team & access');
      await driver.click('.team-messages-shortcut');
      await driver.ready('.panel .section-head button.primary');
      await fits();
      await driver.evaluate(`(() => {
        const select = document.querySelector('#team-property');
        select.selectedIndex = 1;
        select.dispatchEvent(new Event('change', {bubbles:true}));
      })()`);
      await driver.ready('.work-queues button');
      assert.deepEqual(await driver.evaluate('Array.from(document.querySelectorAll(".tabs button"), b => b.textContent.trim())'),
        ['Overview','Rooms','Visits','Messages']);
      checks.push(width+': Owners can invite and open Team messages, with work tabs available on delegated properties');
      current=null; requests=[];
      await driver.navigate(origin+'/property-team#invitation='+token);
      await driver.ready('app-manager-invitation a.primary');
      assert.equal(await driver.evaluate("location.pathname"),'/manager-invitation');
      assert((await driver.evaluate('document.body.innerText')).includes('Create manager account'));
      await invitationFits(); await screenshot(width+'-guest-invitation'); checks.push(width+': old email link opens recipient signup page');
      await driver.click('app-manager-invitation a.primary'); await driver.ready('app-signup input[type="email"]');
      assert.equal(await driver.evaluate("document.querySelector('app-signup input[type=email]').value"),invite.email);
      assert(await driver.evaluate("document.querySelector('app-signup input[type=email]').readOnly"));
      await fits(); await screenshot(width+'-manager-signup');
      await driver.send('Page.reload'); await driver.ready('app-signup input[type="email"]');
      assert.equal(await driver.evaluate("document.querySelector('app-signup input[type=email]').value"),invite.email);
      checks.push(width+': manager signup keeps invited email after refresh');
      current=owner; requests=[];
      await driver.navigate(origin+'/property-team#invitation='+token); await driver.ready('app-manager-invitation button.primary');
      assert((await driver.evaluate('document.body.innerText')).includes('Switch to the invited account'));
      assert(!requests.includes('/property-team/properties'),'Owner workspace is never loaded for recipient link');
      await invitationFits(); await screenshot(width+'-owner-account-switch');
      await driver.click('app-manager-invitation button.primary'); await driver.ready('app-signup input[type="email"]');
      assert.equal(current,null); checks.push(width+': signed-in owner explicitly switches into manager signup');
      current = {
        ...manager,
        owner_onboarding_required: true,
        owner_verification_status: 'pending',
        owner_application_status: 'draft',
      };
      await driver.navigate(origin+'/manager-invitation#invitation='+token);
      await driver.ready('app-manager-invitation button.primary');
      await driver.click('app-manager-invitation button.primary');
      await driver.ready('.manager-setup .upload-progress');
      assert.equal(await driver.evaluate('location.pathname'), '/owner-onboarding');
      assert.equal(await driver.evaluate('document.querySelector(".upload-progress").textContent.trim()'), '0 of 2 added');
      assert.deepEqual(await driver.evaluate('Array.from(document.querySelectorAll("app-owner-document .upload"), b => b.disabled)'), [true, true]);
      assert.equal(await driver.evaluate('document.querySelector(".manager-account").open'), false);
      await fits();
      await screenshot(width+'-manager-verification');
      await driver.click('.manager-setup .identity-consent-note input');
      assert.deepEqual(await driver.evaluate('Array.from(document.querySelectorAll("app-owner-document .upload"), b => b.disabled)'), [false, false]);
      assert(await driver.evaluate('document.querySelector(".verification-bottom .primary").disabled'));
      checks.push(width+': manager verification shows two required uploads and unlocks them after consent');
      current=manager; writes=[];
      await driver.navigate(origin+'/manager-invitation#invitation='+token); await driver.ready('app-manager-invitation button.primary');
      assert.equal(await driver.evaluate('document.querySelector("app-manager-invitation button.primary").textContent.trim()'), 'Accept invitation');
      await invitationFits(); await screenshot(width+'-manager-accept');
      await driver.click('app-manager-invitation button.primary');
      await driver.ready('app-manager-invitation a.primary');
      assert.equal(await driver.evaluate('document.querySelector(".decision-copy h2").textContent'), 'Invitation accepted');
      assert.equal(await driver.evaluate('sessionStorage.getItem("kalirent_manager_invitation")'), null);
      await invitationFits(); await screenshot(width+'-manager-confirmation');
      await driver.click('app-manager-invitation a.primary');
      await driver.ready('app-property-team .scope');
      await driver.ready('.work-queues button');
      assert.equal(await driver.evaluate('document.querySelectorAll(".work-queues button").length'), 1);
      assert.equal(await driver.evaluate('document.querySelector("#team-property")'), null);
      await fits();
      await driver.click('.work-queues button');
      await driver.ready('.records .record');
      assert.match(await driver.evaluate('document.querySelector(".records").textContent'), /9:15 AM PHT/);
      assert.match(await driver.evaluate('document.querySelector(".records").textContent'), /Test Tenant/);
      assert.equal(await driver.evaluate('new URLSearchParams(location.search).get("property")'), '8');
      assert.deepEqual(writes,['accepted']); checks.push(width+': matching approved manager accepts, sees confirmation, and opens the assigned property');

      const recordList = '.records .record';
      const cardTop = await driver.evaluate('document.querySelector(".panel:has(> .records)").getBoundingClientRect().top');
      await driver.click('.access-panel summary');
      await driver.ready('.access-panel[open] .access-content');
      assert(await driver.evaluate(`(() => {
        const overlay = document.querySelector('.access-content');
        const box = overlay.getBoundingClientRect();
        const record = document.querySelector('.panel:has(> .records)').getBoundingClientRect();
        const y = Math.max(record.top, box.top) + 2;
        return Math.abs(document.querySelector('.access-panel').getBoundingClientRect().width - box.width) < 1
          && y < Math.min(record.bottom, box.bottom)
          && overlay.contains(document.elementFromPoint(box.left + 15, y));
      })()`));
      assert.equal(await driver.evaluate('document.querySelector(".panel:has(> .records)").getBoundingClientRect().top'), cardTop);
      await fits();
      await driver.click('.manager-actions a');
      await driver.ready('app-customer-support .support-header');
      assert.equal(await driver.evaluate('location.pathname + location.search'), '/property-team?property=8&tab=support');
      assert.equal(await driver.evaluate('!!document.querySelector(".tabs, .support-workspace .support-hint")'), false);
      await fits();
      await driver.click('.support-header .support-primary');
      await driver.ready('.support-create[open]');
      await driver.click('.support-create .support-x');
      await driver.click('.manager-actions a');
      await driver.ready(recordList);
      assert.equal(await driver.evaluate('location.pathname + location.search'), '/property-team?property=8');

      await driver.evaluate(`Array.from(document.querySelectorAll('.tabs button')).find(button => button.textContent.trim() === 'Rooms').click()`);
      await driver.ready('.record-card .pagination button:last-child:enabled');
      assert.equal(await driver.evaluate('document.querySelectorAll(".records .record").length'), 50);
      assert.match(await driver.evaluate('document.querySelector(".record .room-availability").textContent'), /3 of 5 slots available/);
      await driver.ready('.record .room-photo-preview img');
      assert(await driver.evaluate(`(async () => {
        const preview = document.querySelector('.record .room-photo-preview img');
        await preview.decode();
        return preview.naturalWidth > 0;
      })()`));
      assert(await driver.evaluate(`(() => {
        const list = document.querySelector('.records');
        list.scrollTop = 600;
        const footer = document.querySelector('.record-card .pagination').getBoundingClientRect();
        return list.scrollTop > 0 && document.documentElement.scrollHeight <= innerHeight + 1 &&
          footer.bottom <= innerHeight && footer.top >= list.getBoundingClientRect().bottom;
      })()`), 'A full page of rooms must scroll inside its card with pagination in view');
      await fits();
      await driver.evaluate('document.querySelector(".records").scrollTop = 0');
      await screenshot(width+'-manager-rooms');
      await driver.evaluate('document.querySelector(".records").scrollTop = 600');
      await driver.click('.record-card .pagination button:last-child');
      await driver.ready('.record-card .pagination button:first-child:enabled');
      assert.equal(await driver.evaluate('document.querySelector(".pagination span").textContent.trim()'), 'Page 2');
      assert.equal(await driver.evaluate('document.querySelector(".records").scrollTop'), 0);
      assert.equal(await driver.evaluate('document.querySelectorAll(".records .record").length'), 3);
      await driver.click('.records .record');
      await driver.ready('app-property-team > dialog[open] .record-banner');
      assert.match(await driver.evaluate('document.querySelector(".record-banner").textContent'), /Room 151/);
      assert.match(await driver.evaluate('document.querySelector(".record-room-availability").textContent'), /3 of 5 slots available/);
      await driver.click('.room-photo-gallery .photo-open');
      await driver.ready('.room-photo-viewer[open] img');
      assert(await driver.evaluate(`(async () => {
        const photo = document.querySelector('.room-photo-viewer[open] img');
        await photo.decode();
        return photo.naturalWidth > 0;
      })()`));
      await driver.click('.room-photo-viewer .photo-viewer-close');
      const roomDialog = 'app-property-team > dialog[open]';
      const editAction = roomDialog + ' .dialog-actions .primary';
      const confirmDialog = 'app-action-confirmation dialog[open]';
      assert.equal(await driver.evaluate('document.querySelector("#room-description")'), null);
      assert.equal(await driver.evaluate(`document.querySelector("${editAction}").textContent.trim()`), 'Edit room');
      await driver.click(editAction);
      await driver.ready(editAction + ':disabled');
      await driver.fill('#room-description', 'Unsaved description');
      await driver.ready(editAction + ':enabled');
      await driver.fill('#room-description', '  Original room description  ');
      await driver.ready(editAction + ':disabled');
      await driver.click(roomDialog + ' .check input[type=checkbox]');
      await driver.ready(editAction + ':enabled');
      await driver.click(roomDialog + ' .check input[type=checkbox]');
      await driver.ready(editAction + ':disabled');
      await driver.fill('#room-description', 'Unsaved description');
      await driver.click(roomDialog + ' .dialog-head .close');
      await driver.ready(confirmDialog);
      assert.equal(await driver.evaluate('document.querySelector("app-action-confirmation h2").textContent'), 'Discard room changes?');
      assert.equal(await driver.evaluate('document.querySelector(".action-cancel").textContent.trim()'), 'Continue editing');
      await driver.click(confirmDialog + ' .action-cancel');
      assert.equal(await driver.evaluate('document.querySelector("#room-description").value'), 'Unsaved description');
      await driver.evaluate('document.querySelector("#room-description").focus()');
      await driver.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
      await driver.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
      await driver.ready(confirmDialog);
      await driver.click(confirmDialog + ' .action-confirm');
      assert.deepEqual(roomEdits, []);
      await driver.click('.records .record');
      await driver.click(editAction);
      await driver.ready(editAction + ':disabled');
      assert.equal(await driver.evaluate('document.querySelector("#room-description").value'), 'Original room description');
      await driver.fill('#room-description', 'Updated room description');
      await driver.click(editAction + ':enabled');
      await driver.ready(confirmDialog);
      assert.equal(await driver.evaluate('document.querySelector("app-action-confirmation h2").textContent'), 'Save room changes?');
      assert.deepEqual(roomEdits, []);
      await driver.click(confirmDialog + ' .action-cancel');
      assert.equal(await driver.evaluate('document.querySelector("#room-description").value'), 'Updated room description');
      await driver.click(editAction + ':enabled');
      await driver.click(confirmDialog + ' .action-confirm');
      await driver.ready(confirmDialog + ' .action-confirm-error');
      assert.equal(await driver.evaluate('document.querySelector("#room-description").value'), 'Updated room description');
      assert.deepEqual(roomEdits, []);
      await driver.click(confirmDialog + ' .action-confirm');
      await driver.ready('.toast[role=status]');
      assert.deepEqual(roomEdits, [{description:'Updated room description',isPublic:true}]);
      await driver.click('.record-card .pagination button:first-child');
      await driver.ready('.record-card .pagination button:last-child:enabled');
      await driver.click('.record-card .pagination button:last-child');
      await driver.ready('.record-card .pagination button:first-child:enabled');
      await driver.click('.records .record');
      await driver.ready(roomDialog + ' .text-block');
      assert.match(await driver.evaluate('document.querySelector(".text-block").textContent'), /Updated room description/);
      await driver.click(roomDialog + ' .dialog-head .close');

      const logoutCount = requests.filter(request => request === '/auth/logout').length;
      await driver.click('.manager-actions button');
      await driver.ready('app-action-confirmation dialog[open]');
      assert.equal(await driver.evaluate('document.querySelector("app-action-confirmation h2").textContent'), 'Sign out?');
      await driver.click('app-action-confirmation .action-cancel');
      assert.equal(requests.filter(request => request === '/auth/logout').length, logoutCount);
      assert.equal(current, manager);
      await driver.click('.manager-actions button');
      await driver.ready('app-action-confirmation dialog[open]');
      await driver.click('app-action-confirmation .action-confirm');
      await driver.ready('app-login input[type=email]');
      assert.equal(requests.filter(request => request === '/auth/logout').length, logoutCount + 1);
      assert.equal(current, null);
      checks.push(width+': Room photos and available slots are visible in the paginated list and room details');
      checks.push(width+': Room edits require changes and confirmation, and can be resumed or discarded');
      checks.push(width+': My access overlays the current card, Support stays in the workspace, and sign-out requires confirmation');
    }
    current=manager; fullRoomAccess=true;
    await driver.navigate(origin+'/property-team?property=8');
    await driver.ready('.work-queues button');
    await driver.evaluate(`Array.from(document.querySelectorAll('.tabs button')).find(button => button.textContent.trim() === 'Rooms').click()`);
    await driver.click('.records .record');
    await driver.click('app-property-team > dialog[open] .dialog-actions .primary');
    await driver.ready('app-room-edit-fields [name=editRoomRate]');
    assert(await driver.evaluate('document.querySelector("app-room-edit-fields input[type=file]") !== null'));
    await driver.ready('app-property-team > dialog[open] .dialog-actions .primary:disabled');
    await driver.click('app-room-edit-fields .edit-reservation-card summary');
    await driver.ready('.edit-reservation-card[open] #edit-reservation-window');
    assert.equal(await driver.evaluate('document.querySelector(".edit-reservation-status").textContent.trim()'), 'Off');
    for (const width of [1440, 360]) {
      await driver.send('Emulation.setDeviceMetricsOverride', {width, height:800, deviceScaleFactor:1, mobile:width<700});
      assert(await driver.evaluate(`(() => {
        const fee = document.querySelector('#edit-reservation-amount');
        const window = document.querySelector('#edit-reservation-window');
        return [fee, window].every(input => {
          const label = input.labels[0].getBoundingClientRect();
          const field = input.getBoundingClientRect();
          return label.bottom <= field.top && label.left === field.left && field.right <= innerWidth;
        }) && window.getAttribute('aria-describedby') === 'edit-reservation-window-hint'
          && document.querySelector('.edit-reservation-card').scrollWidth <= document.querySelector('.edit-reservation-card').clientWidth;
      })()`));
    }
    await driver.fill('#edit-reservation-amount', '375');
    await driver.fill('#edit-reservation-window', '36');
    assert.match(await driver.evaluate('document.querySelector(".edit-reservation-status").textContent'), /375.*per spot/);
    await driver.click('app-room-edit-fields .editor-photo-open');
    await driver.ready('.room-photo-viewer[open] img');
    await driver.click('.room-photo-viewer .photo-viewer-close');
    await driver.fill('[name=editRoomRate]', '1750');
    await driver.click('.dialog-actions .primary:enabled');
    await driver.ready('app-action-confirmation dialog[open]');
    assert.equal(fullRoomUpdate,undefined);
    await driver.click('app-action-confirmation .action-confirm');
    await driver.ready('.toast[role=status]');
    assert.equal(fullRoomUpdate.monthlyRate,1750);
    assert.equal(fullRoomUpdate.capacity,5);
    assert.equal(fullRoomUpdate.reservationFee,375);
    assert.equal(fullRoomUpdate.reservationHoldHours,36);
    fullRoomAccess=false;
    checks.push('Full room editing keeps reservation labels above their inputs on desktop and mobile and saves the amount and window after confirmation');

    leaseViewAccess=true;
    await driver.navigate(origin+'/property-team?property=8');
    await driver.ready('.work-queues button');
    await driver.evaluate(`Array.from(document.querySelectorAll('.tabs button')).find(button => button.textContent.trim() === 'Leases').click()`);
    await driver.ready('.record-card');
    assert.equal(await driver.evaluate('document.querySelector(".record-card .section-head button.primary")'), null);
    leaseCreateAccess=true;
    for (const width of [1440,390]) {
      leaseCreated=undefined;
      await driver.send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:900,deviceScaleFactor:1,mobile:width===390});
      await driver.navigate(origin+'/property-team?property=8');
      await driver.ready('.work-queues button');
      await driver.evaluate(`Array.from(document.querySelectorAll('.tabs button')).find(button => button.textContent.trim() === 'Leases').click()`);
      await driver.click('.record-card .section-head button.primary');
      await driver.ready('.lease-create-form select[name=roomId] option[value="1"]');
      assert(await driver.evaluate(`document.querySelector('.lease-create-form').getBoundingClientRect().right <= innerWidth`));
      await driver.fill('.lease-create-form [name=tenantEmail]', 'lease-tenant@example.test');
      await driver.fill('.lease-create-form [name=roomId]', '1');
      await driver.fill('.lease-create-form [name=startDate]', '2026-12-15');
      await driver.fill('.lease-create-form [name=rentDueTiming]', 'lease_start');
      await driver.click('.lease-create-form [name=termsConfirmed]');
      await driver.click('.lease-create-form [type=submit]');
      await driver.ready('.toast[role=status]');
      await driver.ready('.record-card .record');
      assert.equal(leaseCreated.status, 'active');
    }
    leaseViewAccess=false;
    leaseCreateAccess=false;
    checks.push('Creation permission unlocks the shared Add lease form and refreshes the manager’s lease list on desktop and mobile');
    current = null; multipleProperties = true;
    await driver.navigate(origin+'/auth/login');
    await driver.fill('app-login input[type=email]', manager.email);
    await driver.fill('app-login input[type=password]', 'fixture-password-only');
    await driver.click('app-login button.primary');
    await driver.ready('#team-property');
    assert.equal(await driver.evaluate('location.pathname'), '/property-team');
    await driver.evaluate(`(() => {
      const select = document.querySelector('#team-property');
      select.selectedIndex = 2;
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await driver.ready('.work-queues + .muted');
    assert.match(await driver.evaluate('document.querySelector(".scope").textContent'), /Managing for Second Owner/);
    assert.equal(await driver.evaluate('new URLSearchParams(location.search).get("property")'), '9');
    await driver.send('Page.reload');
    await driver.ready('.work-queues + .muted');
    assert.deepEqual(await driver.evaluate('Array.from(document.querySelectorAll(".tabs button"), b=>b.textContent.trim())'), ['Overview','Rooms']);
    checks.push('Returning manager signs in, switches properties and refreshes with only the selected property permissions');
    multipleProperties = false;
    current = {
      ...manager,
      owner_onboarding_required: true,
      owner_verification_status: 'pending',
      owner_application_status: 'draft',
    };
    for (const [width, height] of [[1536, 728], [1366, 600], [1024, 500], [320, 568]]) {
      const desktop = width >= 900;
      await driver.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !desktop });
      await driver.navigate(origin+'/owner-onboarding');
      await driver.ready('.manager-setup .upload-progress');
      if (desktop) await desktopVerificationFits();
      await driver.click('.identity-consent-note input');
      await driver.evaluate(`(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 120;
        canvas.height = 80;
        canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        for (const input of document.querySelectorAll('app-owner-document input[type=file]')) {
          const transfer = new DataTransfer();
          transfer.items.add(new File([blob], 'test-document.png', { type: 'image/png' }));
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`);
      await driver.ready('.manager-setup .upload-progress.complete');
      await driver.click('.verification-bottom input');
      assert(await driver.evaluate('!document.querySelector(".verification-bottom .primary").disabled'));
      if (desktop) {
        await desktopVerificationFits();
        await driver.click('.manager-account summary');
        await desktopVerificationFits();
      } else {
        await fits();
        assert(await driver.evaluate(`(() => {
          const [first, second] = document.querySelectorAll('app-owner-document');
          const [discard, save, submit] = document.querySelectorAll('.form-actions button');
          return second.getBoundingClientRect().top >= first.getBoundingClientRect().bottom &&
            save.getBoundingClientRect().top === submit.getBoundingClientRect().top &&
            discard.getBoundingClientRect().bottom <= save.getBoundingClientRect().top;
        })()`));
      }
      await driver.click('.verification-bottom .primary');
      await driver.ready('app-editor-confirmation dialog[open]');
      checks.push(`${width}x${height}: manager verification keeps both uploads and submission accessible`);
    }
    current = tenant;
    invite.permissions = ['rooms', 'edit_rooms', 'bookings', 'review_bookings', 'visits', 'manage_visits',
      'maintenance', 'manage_maintenance', 'leases', 'payments', 'messages'];
    for (const [width, height] of [[1440, 900], [1366, 600], [390, 660], [320, 568], [640, 360]]) {
      await driver.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 850 });
      await driver.navigate(origin + '/manager-invitation#invitation=' + token);
      await driver.ready('app-manager-invitation .account-note .next-steps');
      await invitationFits();
      await screenshot(`${width}x${height}-tenant-invitation`);
      const copySize = await driver.evaluate(`(() => {
        const copy = document.querySelector('.decision-copy');
        return { required: copy.scrollHeight, available: copy.clientHeight };
      })()`);
      assert(copySize.required <= copySize.available + 1, `Next steps must fit at ${width}x${height}: ${JSON.stringify(copySize)}`);
      await driver.evaluate('document.querySelector(".access-trigger").focus()');
      await driver.click('.access-trigger');
      await driver.ready('.permissions-dialog[open]');
      assert.equal(await driver.evaluate('document.querySelectorAll(".permissions-dialog li").length'), 11);
      await invitationFits();
      await driver.click('.permissions-dialog .close');
      assert(await driver.evaluate('document.activeElement.matches(".access-trigger")'));
      checks.push(`${width}x${height}: next steps and buttons fit; permissions open without shifting the page`);
    }
    assert.deepEqual(driver.errors,[]); console.log(JSON.stringify({passed:true,checks},null,2));
  } finally { if(driver)await driver.close(); if(server)await new Promise(resolve=>server.close(resolve)); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});

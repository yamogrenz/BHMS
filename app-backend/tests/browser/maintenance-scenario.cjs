const assert = require('node:assert/strict');
let rows = [],
  writes = [];
const now = () => new Date().toISOString();
function seed(title = 'Door handle is loose') {
  const id = Math.max(0, ...rows.map((row) => row.id)) + 1;
  const row = {
    id,
    lease_id: 11,
    room_id: 4,
    title,
    description: 'The door handle is loose and needs inspection before it breaks.',
    category: 'structural',
    priority: 'normal',
    status: 'pending',
    owner_response: '',
    version: 1,
    room_number: 'Room 101',
    property_name: 'Estancia Cozy Boarding House',
    tenant_name: 'Jamie Tenant',
    owner_name: 'Alex Property Owner',
    created_at: now(),
    updated_at: now(),
    events: [
      {
        id: 1,
        actor_role: 'tenant',
        actor_name: 'Jamie Tenant',
        from_status: null,
        to_status: 'pending',
        note: 'Request submitted.',
        created_at: now(),
      },
    ],
  };
  rows.push(row);
  return row;
}
function reset() {
  rows = [];
  writes = [];
}
function response(endpoint, request) {
  const body = request.postData ? JSON.parse(request.postData) : {};
  if (endpoint.endsWith('/options'))
    return [
      {
        lease_id: 11,
        room_id: 4,
        room_number: 'Room 101',
        property_name: 'Estancia Cozy Boarding House',
        owner_name: 'Alex Property Owner',
      },
    ];
  const match = endpoint.match(/\/maintenance\/(\d+)$/);
  if (match) {
    const row = rows.find((row) => row.id === Number(match[1]));
    if (request.method === 'PATCH') {
      writes.push({ type: 'update', body });
      const previous = row.status;
      row.status = body.status;
      row.version++;
      row.updated_at = now();
      const role = body.status === 'cancelled' ? 'tenant' : 'owner';
      if (role === 'owner' && body.note) row.owner_response = body.note;
      row.events.push({
        id: row.events.length + 1,
        actor_role: role,
        actor_name: role === 'owner' ? 'Alex Property Owner' : 'Jamie Tenant',
        from_status: previous,
        to_status: row.status,
        note: body.note,
        created_at: now(),
      });
    }
    return row;
  }
  if (request.method === 'POST') {
    writes.push({ type: 'create', body });
    const existing = rows.find((row) => row.clientRequestId === body.clientRequestId);
    if (existing) return existing;
    const row = seed(body.title);
    Object.assign(row, {
      description: body.description,
      category: body.category,
      priority: body.priority,
      photos: body.photos || [],
      photo_count: body.photos?.length || 0,
      clientRequestId: body.clientRequestId,
    });
    return row;
  }
  return rows.map(({ photos, ...row }) => row);
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  let checks = 0;
  reset();
  await evaluate(`localStorage.removeItem('bhms:owner:1:activity-v1');localStorage.removeItem('bhms:owner:1:sidebar-seen-v1');`);
  async function visit(role) {
    setRole(role);
    await evaluate(
      `localStorage.setItem('bhms_token','maintenance-layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: role === 'tenant' ? 2 : 1, full_name: role === 'tenant' ? 'Jamie Tenant' : 'Alex Property Owner', email: role + '@example.test', role }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=maintenance' });
    await ready('.maintenance-card');
    await ready('.maintenance-create-trigger,.maintenance-record,.maintenance-empty');
  }
  async function fill(selector, value, event = 'input') {
    await evaluate(
      `(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`,
    );
  }
  async function click(selector) {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }
  async function layout(label) {
    await check(`maintenance ${label} ${width}x${height}`);
    checks++;
  }
  async function fillsRecordSpace() {
    const dimensions = await evaluate(`(()=>{
      const main=document.querySelector('.main-content'),card=document.querySelector('.maintenance-card'),list=document.querySelector('.maintenance-list');
      const mainBox=main.getBoundingClientRect(),cardBox=card.getBoundingClientRect(),listBox=list.getBoundingClientRect();
      return { cardGap: cardBox.bottom-(mainBox.bottom-parseFloat(getComputedStyle(main).paddingBottom)),
        listGap: listBox.bottom-(cardBox.bottom-parseFloat(getComputedStyle(card).paddingBottom)-1), recordHeight: listBox.height };
    })()`);
    if (Math.abs(dimensions.cardGap)>3 || Math.abs(dimensions.listGap)>3 || dimensions.recordHeight<=70)
      await screenshot(`maintenance-space-${width}x${height}`);
    assert(Math.abs(dimensions.cardGap)<=3 && Math.abs(dimensions.listGap)<=3 && dimensions.recordHeight>70,
      'Maintenance card and records must fill the remaining dashboard space: '+JSON.stringify(dimensions));
  }
  async function saveOwner() {
    await click('.maintenance-save');
    await ready('.editor-confirmation[open]');
    await layout('owner update confirmation');
    await click('.editor-confirm-action');
    await ready('.maintenance-toast');
    assert(await evaluate(`!document.querySelector('.maintenance-dialog')`));
  }
  await visit('tenant');
  assert(await evaluate(`!document.querySelector('[aria-label="Refresh maintenance requests"]')`));
  await layout('tenant empty list');
  await fillsRecordSpace();
  if (width <= 700) {
    await click('.filter-summary');
    await ready('.filters-expanded .filter-panel');
    await layout('mobile filter sheet');
    await fill('.maintenance-filters input', 'faucet');
    await click('.filter-reset');
    assert.equal(await evaluate(`document.querySelector('.maintenance-filters input').value`), '');
    await click('.filter-show-results');
    assert(await evaluate(`!document.querySelector('.filters-expanded')`));
  }
  assert(
    await evaluate(
      `[...document.querySelectorAll('.nav-item')].some(item=>item.textContent.includes('Maintenance'))`,
    ),
    'Tenant must have Maintenance navigation',
  );
  await click('.maintenance-create-trigger');
  await ready('.maintenance-title');
  assert(await evaluate(`document.querySelector('.maintenance-submit').disabled`));
  await fill('.maintenance-title', 'Bathroom faucet is leaking');
  await fill(
    '.maintenance-description',
    'Water leaks from the bathroom faucet at night and the floor gets wet. Please inspect the tap and its fittings.',
  );
  await evaluate(`(()=>{
    const files=new DataTransfer();
    for(const color of ['#bbdfd3','#eacb9b']) {
      const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
      const context=canvas.getContext('2d');context.fillStyle=color;context.fillRect(0,0,640,480);
      context.fillStyle='#153d35';context.font='36px sans-serif';context.fillText('Bathroom issue',40,240);
      const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
      files.items.add(new File([bytes],'issue.png',{type:'image/png'}));
    }
    const input=document.querySelector('.maintenance-photo-input');input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await ready('.maintenance-photo-tile');
  assert.equal(await evaluate(`document.querySelectorAll('.maintenance-photo-tile').length`), 2);
  await layout('tenant request form');
  if ([1920, 390, 320].includes(width)) await screenshot(`maintenance-tenant-create-${width}`);
  await click('.maintenance-close');
  await ready('.editor-confirmation.is-discard[open]');
  await layout('tenant draft protection');
  await click('.editor-keep-editing');
  await ready('.maintenance-dialog[open]');
  assert(
    await evaluate(
      `document.querySelector('.maintenance-title').value==='Bathroom faucet is leaking'`,
    ),
  );
  await click('.maintenance-submit');
  await ready('.maintenance-record');
  assert.equal(writes.filter((write) => write.type === 'create').length, 1);
  assert.equal(writes[0].body.ownerId, undefined);
  assert.equal(writes[0].body.tenantId, undefined);
  assert.equal(writes[0].body.photos.length, 2);
  await layout('tenant sent request');
  await fillsRecordSpace();
  if ([1920, 390, 320].includes(width)) await screenshot(`maintenance-tenant-list-${width}`);
  await evaluate(`(()=>{const row=document.querySelector('[aria-label^="Open request #1:"]');row.focus();row.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()`);
  await ready('.maintenance-awaiting');
  await layout('tenant pending details');
  if ([1920, 390, 320].includes(width)) await screenshot(`maintenance-tenant-details-${width}`);
  await click('.maintenance-close');
  seed();
  await visit('owner');
  await ready('.maintenance-record');
  await layout('owner request list');
  await fillsRecordSpace();
  assert(await evaluate(`document.querySelector('.maintenance-record-tenant')?.textContent.includes('Jamie Tenant') && !document.querySelector('.maintenance-row-cancel,.maintenance-create-trigger')`));
  if ([1920,390,320].includes(width)) await screenshot(`maintenance-owner-list-${width}`);
  if ([1920,390].includes(width)) {
    await send('Page.navigate', {url: origin + '/dashboard'});
    await ready('app-owner-overview');
    const incoming = seed('New maintenance issue from tenant');
    incoming.id = 100;
    await send('Page.reload', {ignoreCache: true});
    await ready('app-owner-overview');
    await ready('.users-nav-badge');
    assert.equal(await evaluate(`[...document.querySelectorAll('.nav-item')].find(item=>item.textContent.includes('Maintenance'))?.querySelector('.users-nav-badge')?.textContent.trim()`), '1');
    await evaluate(`[...document.querySelectorAll('.nav-item')].find(item=>item.textContent.includes('Maintenance')).click()`);
    await ready('[aria-label^="Open request #100:"].record-unread .record-new-badge');
    assert(await evaluate(`![...document.querySelectorAll('.nav-item')].find(item=>item.textContent.includes('Maintenance'))?.querySelector('.users-nav-badge')`));
    await layout('owner new request highlight');
    if ([1920,390].includes(width)) await screenshot(`maintenance-owner-new-record-${width}`);
    await click('[aria-label^="Open notifications,"]');
    await ready('.toolbar-alert-record');
    assert(await evaluate(`[...document.querySelectorAll('.toolbar-alert-record')].some(item=>item.textContent.includes('New maintenance issue from tenant') && item.querySelector('.notification-unread-dot'))`));
    await layout('owner maintenance notification');
    await evaluate(`[...document.querySelectorAll('.toolbar-alert-record')].find(item=>item.textContent.includes('New maintenance issue from tenant')).click()`);
    await ready('.maintenance-dialog[open]');
    assert(await evaluate(`document.querySelector('.maintenance-dialog').textContent.includes('New maintenance issue from tenant') && !document.querySelector('[aria-label^="Open request #100:"].record-unread')`));
    await layout('owner notification opens request');
    await click('.maintenance-close');
    rows = rows.filter(row=>row.id !== 100);
    await visit('owner');
  }
  if (width <= 700) {
    await click('.filter-search-button');
    await ready('.filters-expanded .filter-panel');
    await layout('owner mobile filters');
    await fill('.maintenance-filters input', 'faucet');
    await click('.filter-show-results');
    assert.equal(await evaluate(`document.querySelectorAll('.maintenance-record').length`),1);
    await click('.filter-summary');
    await ready('.filters-expanded .filter-panel');
    await click('.filter-reset');
    await click('.filter-show-results');
  }
  assert(
    await evaluate(
      `[...document.querySelectorAll('.nav-item')].some(item=>item.textContent.includes('Maintenance'))`,
    ),
    'Owner must have Maintenance navigation',
  );
  await click('[aria-label="Review request #1"]');
  await ready('.maintenance-owner-form');
  assert(await evaluate(`document.querySelector('.maintenance-review-dialog').matches(':modal') && document.querySelector('#maintenance-dialog-title').textContent.includes('Update maintenance request')`));
  await layout('owner focused update card');
  await click('.maintenance-review-details');
  await ready('.maintenance-issue-photos img');
  if ([1920,390,320].includes(width)) await screenshot(`maintenance-owner-details-${width}`);
  await click('.maintenance-issue-photos .maintenance-photo-open');
  await ready('.room-photo-viewer[open]');
  await layout('owner larger issue photo');
  const originalPhoto = await evaluate(`document.querySelector('.photo-viewer-stage img').src`);
  await click('.room-photo-viewer .photo-next');
  assert.notEqual(
    await evaluate(`document.querySelector('.photo-viewer-stage img').src`),
    originalPhoto,
  );
  await click('.photo-viewer-close');
  assert(await evaluate(`document.querySelector('.maintenance-dialog').matches(':modal')`));
  await click('.maintenance-open-update');
  await ready('.maintenance-owner-form');
  assert(
    await evaluate(`document.querySelector('.maintenance-save').disabled`),
    'Unchanged requests cannot be saved',
  );
  await fill('.maintenance-update-status', 'in_progress', 'change');
  await fill('.maintenance-owner-note', 'A plumber will visit tomorrow afternoon.');
  await layout('owner repair plan');
  if ([1920, 390, 320].includes(width)) await screenshot(`maintenance-owner-update-${width}`);
  await saveOwner();
  assert.equal(rows[0].status, 'in_progress');
  assert.equal(rows[0].events.length, 2);
  await click('[aria-label="Review request #1"]');
  await ready('.maintenance-owner-form');
  await fill('.maintenance-update-status', 'resolved', 'change');
  await fill('.maintenance-owner-note', 'Faucet replaced and tested. No more leaks.');
  await saveOwner();
  assert.equal(rows[0].status, 'resolved');
  await click('[aria-label="Review request #2"]');
  await ready('.maintenance-owner-form');
  await fill('.maintenance-update-status', 'declined', 'change');
  assert(
    await evaluate(`document.querySelector('.maintenance-save').disabled`),
    'Declining must require a reason',
  );
  await fill(
    '.maintenance-owner-note',
    'This is the tenant-owned cabinet; please contact the supplier.',
  );
  await saveOwner();
  assert.equal(rows[1].status, 'declined');
  seed('Kitchen light needs replacement');
  await visit('tenant');
  await ready('.maintenance-record');
  await click('[aria-label^="Open request #1:"]');
  await ready('.maintenance-history li');
  await click('.maintenance-issue-photos .maintenance-photo-open');
  await ready('.room-photo-viewer[open]');
  await layout('tenant larger issue photo');
  await click('.photo-viewer-close');
  assert(
    await evaluate(
      `document.querySelectorAll('.maintenance-history li').length===3 && document.querySelector('.maintenance-owner-response').textContent.includes('Faucet replaced') && !document.querySelector('.maintenance-owner-form')`,
    ),
    'Tenant must see owner responses and the complete action history',
  );
  await layout('tenant repair history');
  if ([1920, 390].includes(width)) await screenshot(`maintenance-tenant-history-${width}`);
  await click('.maintenance-close');
  await click('[aria-label="Cancel request #3"]');
  await ready('.maintenance-cancel-confirm[open]');
  assert(await evaluate(`document.querySelector('.maintenance-cancel-confirm').matches(':modal') && !document.querySelector('.maintenance-dialog[open]') && document.activeElement.classList.contains('maintenance-keep-request')`));
  await layout('tenant cancellation confirmation');
  if ([1920,390,320].includes(width)) await screenshot(`maintenance-cancel-confirmation-${width}`);
  await click('.maintenance-keep-request');
  assert(await evaluate(`!document.querySelector('.maintenance-cancel-confirm') && !document.querySelector('.maintenance-dialog')`));
  assert.equal(rows[2].status, 'pending');
  await click('[aria-label="Cancel request #3"]');
  await ready('.maintenance-cancel-confirm[open]');
  await click('.maintenance-cancel-confirm-button');
  await ready('.maintenance-toast');
  assert.equal(rows[2].status, 'cancelled');
  if (width <= 700) { await click('.filter-summary'); await ready('.filters-expanded .filter-panel'); }
  await fill('.maintenance-filters select', 'resolved', 'change');
  if (width <= 700) await click('.filter-show-results');
  await layout('tenant status filter');
  assert(await evaluate(`document.querySelectorAll('.maintenance-record').length===1`));
  for (let index = 0; index < 30; index++) seed(`Maintenance issue ${index + 4}`);
  await visit('tenant');
  await ready('.maintenance-record');
  await layout('tenant long request list');
  assert(await evaluate(`(()=>{const list=document.querySelector('.maintenance-list');list.scrollTop=list.scrollHeight;return list.scrollHeight>list.clientHeight&&list.scrollTop>0&&list.getBoundingClientRect().bottom<=innerHeight+1;})()`), 'Long lists must stay scrollable inside the viewport');
  await visit('owner');
  await ready('.maintenance-record');
  await fillsRecordSpace();
  await layout('owner long request list');
  assert(await evaluate(`(()=>{const list=document.querySelector('.maintenance-list');list.scrollTop=list.scrollHeight;return list.scrollHeight>list.clientHeight&&list.scrollTop>0;})()`), 'Owner long lists must remain scrollable');
  console.log(
    `PASS ${width}x${height}: tenant submission, owner progress/resolution/decline, history and cancellation`,
  );
  return checks;
}
module.exports = { response, run };

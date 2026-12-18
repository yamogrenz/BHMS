const assert = require('node:assert/strict');
let fixtures = {}, writes = [];

function response(endpoint, request) {
  if (request.method === 'GET') {
    if (endpoint === '/api/bookings') return [{ ...fixtures.booking, owner_id: 1, tenant_id: 2, status: 'confirmed' }];
    if (endpoint === '/api/leases') return [{ ...fixtures.lease, owner_id: 1, tenant_id: 2 }];
    if (endpoint === '/api/visits') return [{ ...fixtures.visit, owner_id: 1, tenant_id: '2', status: 'approved' }];
    if (endpoint === '/api/messages/contacts/2') return { id: 2, full_name: 'Maria Tenant', role: 'tenant' };
  }
  if (endpoint === '/api/messages/conversations' && request.method === 'POST') {
    const payload = JSON.parse(request.postData); writes.push(payload);
    assert.equal(payload.contactId, 2);
    return { id: 27 };
  }
  if (endpoint === '/api/messages/conversations/27/messages' && request.method === 'POST') {
    const payload = JSON.parse(request.postData); writes.push(payload);
    return { id: 98, sender_id: 1, body: payload.body, photos: payload.photos || [], created_at: new Date().toISOString(), client_message_id: payload.clientMessageId };
  }
}

async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole, bookings, leases, visits }) {
  fixtures = { booking: bookings[0], lease: leases[0], visit: visits[0] }; writes = [];
  const rows = { bookings: '.booking-record,.booking-mobile-card', leases: 'app-owner-leases .lease-record', visits: '.visit-request-record,.visit-mobile-card' };
  const details = { bookings: '.owner-booking-details', leases: '.lease-details-modal', visits: '.visit-details-modal' };
  for (const tab of ['bookings', 'leases', 'visits']) {
    await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: 1, role: 'owner', full_name: 'Garden Owner', email: 'owner@example.test' }))});`);
    setRole('owner', tab);
    await send('Page.navigate', { url: origin + '/dashboard?tab=' + tab });
    await ready(rows[tab]);
    await evaluate(`[...document.querySelectorAll(${JSON.stringify(rows[tab])})].find(el=>el.getClientRects().length).click()`);
    await ready(details[tab]);
    const before = writes.length;
    await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(details[tab] + ' button')})].find(b=>b.getAttribute('aria-label')==='Message tenant');if(!b)throw Error('Missing Message tenant');b.focus();b.click();})()`);
    await ready('.browse-message[open] .recipient strong');
    assert.equal(writes.length, before, 'Opening the popup must not create a chat');
    assert(await evaluate(`document.querySelector('.browse-message h2').textContent.trim()==='Message tenant'&&document.querySelector('.browse-message .recipient strong').textContent.trim()==='Maria Tenant'`));
    assert(await evaluate(`(()=>{const d=document.querySelector('.browse-message'),r=d.getBoundingClientRect();return d.matches(':modal')&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&d.scrollWidth<=d.clientWidth+1&&document.querySelector('.app-shell').inert;})()`), 'Popup must fit the viewport');
    await check(`owner ${tab} Message tenant ${width}x${height}`);
    await evaluate(`(()=>{const canvas=document.createElement('canvas');canvas.width=80;canvas.height=60;const c=canvas.getContext('2d');c.fillStyle='#16796d';c.fillRect(0,0,80,60);const data=canvas.toDataURL('image/png'),bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0)),transfer=new DataTransfer();transfer.items.add(new File([bytes],'room-update.png',{type:'image/png'}));const input=document.querySelector('.browse-message input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await ready('.browse-message .attachment img');
    await evaluate(`document.querySelector('.browse-message .photo-preview').click()`);
    await ready('.room-photo-viewer[open]');
    await check(`owner ${tab} Message tenant photo ${width}x${height}`);
    await evaluate(`document.querySelector('.room-photo-viewer[open] .photo-viewer-close').click()`);
    if (tab === 'leases' && [390, 1920].includes(width)) await screenshot('dashboard-message-tenant-' + width);
    await evaluate(`(()=>{const t=document.querySelector('#browse-message-body');t.value='Here is the room update.';t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate(`document.querySelector('.browse-message [type=submit]').click()`);
    await ready('.browse-message .sent-state');
    assert.equal(writes.length, before + 2);
    assert(writes.at(-1).body.includes('Room 101'));
    assert.equal(writes.at(-1).photos.length, 1);
    assert.match(writes.at(-1).photos[0], /^data:image\/png;base64,/);
    await evaluate(`document.querySelector('.browse-message .secondary').click()`);
    await ready(details[tab]);
    assert(await evaluate(`!document.querySelector('app-message-owner')&&!!document.querySelector(${JSON.stringify(details[tab])})&&new URLSearchParams(location.search).get('tab')===${JSON.stringify(tab)}`), 'Sending and closing keeps the original record and tab');
  }
  console.log(`PASS owner Message tenant with photo on bookings, leases and visits ${width}x${height}`);
  return 6;
}
module.exports = { response, run };

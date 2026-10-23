// Browser layout smoke tests using installed Edge, built Angular assets, and mock API data.
// Run: node tests/responsive-layout.cjs (no application database is accessed).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { manilaToday } = require('../routes/payments/rent-reminders');

const assets = path.resolve(__dirname, '../../app-ui/dist/app-ui/browser');
const artifacts = path.resolve(__dirname, '../artifacts/responsive');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const usersOnly = process.argv.includes('--users-only');
const adminOnly = process.argv.includes('--admin-only');
const propertiesOnly = process.argv.includes('--properties-only');
const overviewOnly = process.argv.includes('--overview-only');
const headersOnly = process.argv.includes('--headers-only');
const roomsOnly = process.argv.includes('--rooms-only');
const inventoryViewsOnly = process.argv.includes('--inventory-views-only');
const capacityOnly = process.argv.includes('--capacity-only');
const roomFiltersOnly = process.argv.includes('--room-filters-only');
const bookingsOnly = process.argv.includes('--bookings-only');
const visitDetailsOnly = process.argv.includes('--visit-details-only');
const leasesOnly = process.argv.includes('--leases-only');
const tenantBookingsOnly = process.argv.includes('--tenant-bookings-only');
let tenantPreviewUrl = '', tenantCancellations = [];
let leaseWrites = [], addedLeases = [], leaseDeletes = [], leaseEnds = [], leaseReactivations = [], leaseEdits = [], leaseOverrides = new Map(), deletedLeaseIds = new Set();
let overviewMode = 'normal';
let visitDetailsLong = false;
const owner = { id: 1, full_name: 'Alex Property Owner', email: 'owner@example.com', role: 'owner' };
const accountDocumentImage = index => 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800" viewBox="0 0 1200 1800"><rect width="1200" height="1800" fill="#f4f8f5"/><rect x="80" y="90" width="1040" height="270" rx="25" fill="#176b65"/><text x="140" y="255" font-family="Arial" font-size="78" fill="white">${index ? 'BUSINESS DOCUMENT '+index : 'GOVERNMENT ID'}</text><rect x="100" y="470" width="1000" height="35" fill="#9db5aa"/><rect x="100" y="570" width="800" height="35" fill="#9db5aa"/><rect x="100" y="670" width="900" height="35" fill="#9db5aa"/><rect x="100" y="850" width="1000" height="750" rx="20" fill="#d9e8df"/></svg>`);
const accounts = Array.from({ length:31 },(_,i) => ({ id:i+1,full_name:i === 0 ? 'Maria Santos' : i === 1 ? 'Alex Owner With A Longer Full Name For Mobile Layout' : `Registered User ${i+1}`,email:i === 0 ? 'maria.santos@example.com' : i === 1 ? 'alex.owner.with.a.long.email.address@example.com' : `user${i+1}@example.com`,role:['tenant','owner','admin'][i%3],is_active:i%4 !== 0,owner_verification_status:['pending','approved','rejected'][Math.floor(i/3)%3],phone_number:'09171234567',created_at:'2026-10-01T04:30:00Z',...(i%3 === 1 && i !== 7 ? { government_id_image:accountDocumentImage(0),business_documents:Array.from({ length:5 },(_,index) => accountDocumentImage(index+1)),permit_image:accountDocumentImage(1) } : {}),...(i === 1 ? { profile_image:accountDocumentImage(6) } : {}) }));
const property = { id: 1, name: 'Estancia Cozy Boarding House', address_line: 'Main Street', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'approved', rules: 'No smoking. Quiet hours after 10 PM.', permit_images: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGmEAAAAASUVORK5CYII='] };
const adminProperties = Array.from({ length:18 },(_,index) => ({ ...property,id:index+1,name:index === 0 ? 'Estancia Cozy Boarding House With A Longer Property Name' : `Boarding House ${index+1}`,status:['pending','approved','suspended'][index%3],owner_name:owner.full_name,owner_email:'alex.owner.with.a.long.email.address@example.com',owner_phone_number:'09171234567',email:'property@example.com',contact_number:'09171234567',room_count:2,available_room_count:1,pending_booking_count:3,created_at:'2026-10-01T04:30:00Z',description:'A comfortable property with reliable services for students and professionals. '.repeat(8),rules:'No smoking.\nQuiet hours after 10 PM.\n'+ 'Please respect shared spaces and follow the property policies.\n'.repeat(12),permit_images:[accountDocumentImage(1),accountDocumentImage(2)] }));
let adminPropertyRecords = [];
let propertyWrites = [];
const rooms = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, boarding_house_id: 1, boarding_house_name: property.name, room_number: String(101 + i), monthly_rate: 1500, capacity: 2, available_slots: 2, status: 'available', room_type: 'double', description: 'Comfortable room with Wi-Fi and natural light.', image_urls: [], rules: property.rules }));
const filterRoomFixtures = Array.from({ length:24 },(_,index) => {
  const variant = index % 4;
  const base = [
    { room_number:'101',boarding_house_id:1,boarding_house_name:'BHMS Main',room_type:'bedspace',monthly_rate:1500,capacity:5,available_slots:5,property_amenities:['Free Wi-Fi','Utilities Included'] },
    { room_number:'102',boarding_house_id:1,boarding_house_name:'BHMS Main',room_type:'single',monthly_rate:3000,capacity:2,available_slots:1,property_amenities:['Free Wi-Fi'] },
    { room_number:'201',boarding_house_id:2,boarding_house_name:'ABL Sports Complex',room_type:'double',monthly_rate:5000,capacity:2,available_slots:0,property_amenities:['Utilities Included'] },
    { room_number:'202',boarding_house_id:2,boarding_house_name:'ABL Sports Complex',room_type:'bedspace',monthly_rate:1000,capacity:5,available_slots:2,property_amenities:[],description:'Wi-Fi not included in the rate.' },
  ][variant];
  return { ...rooms[0],...base,id:index+1,room_number:`${base.room_number}-${index+1}`,leased_occupants:base.capacity-base.available_slots };
});
const upcomingMoveIn = new Date(Date.now() + 86400000).toISOString().slice(0,10);
const bookings = Array.from({ length: 12 }, (_, i) => ({ ...rooms[i % rooms.length], id: i + 1, tenant_id: 2, tenant_name: 'Maria Santos', tenant_email: 'maria.santos@example.com', booking_reference: `BK-1790702371234567-${101 + i}`, move_in_date: upcomingMoveIn, status: ['pending', 'confirmed', 'rejected'][i % 3], number_of_occupants: 1, length_of_stay_months: 6, primary_purpose: 'student', created_at: '2026-10-02T08:00:00Z' }));
const visits = bookings.map((booking, i) => ({ ...booking, owner_name: owner.full_name, owner_email: owner.email, status: ['pending', 'approved', 'declined'][i % 3], preferred_visit_date: '2026-10-05', preferred_visit_time: '14:00', message: 'I would like to view this room.' }));
const payments = bookings.map((booking, i) => ({ ...booking, booking_id: booking.id, amount: 1500, payment_for: 'rent', payment_method: 'gcash', payment_status: i === 0 ? 'pending' : 'paid', submitted_by_role: 'tenant', rent_month: '2026-10', reference_number: '1234567890123', gcash_account_name: owner.full_name, gcash_number: '09171234567' }));
const leases = bookings.map((booking, index) => ({ ...booking, edit_version: 'a'.repeat(32), booking_id: booking.id, room_id: index % rooms.length + 1, booking_status: 'confirmed', status: 'active', start_date: '2026-10-01', end_date: null, address_line: property.address_line, barangay: property.barangay, municipality: property.municipality, province: property.province, tenant_phone: '09171234567', deposit_amount: 1500, house_rules_accepted: true, property_rules: property.rules, notes: 'Please provide a desk.', due_day: 1, billing_month: '2026-10', current_due_date: '2026-10-01', current_payment_status: ['paid','unpaid','overdue','pending'][index % 4] }));
const reminderDate = manilaToday(new Date(Date.now() + 3 * 86400000));
const rentReminder = { id: `99:${reminderDate.slice(0,7)}`, reminder_key: `99:${reminderDate}:180000:soon`, booking_id: 99, lease_id: 99, booking_reference: 'BK-reminder-layout', boarding_house_name: property.name, room_number: '109', rent_month: reminderDate.slice(0,7), due_date: reminderDate, days_until_due: 3, amount: 1800, remaining_amount: 1800, status: 'unpaid', can_pay: true, payment_id: null, payment_provider: null, has_unallocated_payments: false, message: `${property.name}: your monthly room fee is due in 3 days. Review and approve your GCash payment.` };
let currentRole = 'owner';
let currentTab = '';
let ownerRecordsMode = 'normal';
let gatewayMode = false;
let userDeletionBlockedMode = false;
const mockInactiveUserIds = new Set();
let userAccountWrites = [];
let extraMockUsers = [];

function ownerRecords(endpoint, records) {
  if (currentRole !== 'owner' || currentTab !== endpoint || ownerRecordsMode === 'normal') return records;
  if (ownerRecordsMode === 'empty') return [];
  return Array.from({ length: 60 }, (_, index) => ({ ...records[index % records.length], id: index + 1,
    ...(inventoryViewsOnly && index % 2 && endpoint === 'properties' ? { name:'Estancia Cozy Boarding House with a Longer Property Name',owner_name:'Alex Property Owner with a Longer Account Name' } : {}),
    ...(inventoryViewsOnly && index % 2 && endpoint === 'rooms' ? { room_number:'North Wing Premium Room 102',boarding_house_name:'Estancia Cozy Boarding House with a Longer Property Name',description:'A longer room description that should stay neatly contained in its card without hiding the record actions.' } : {}),
    ...(inventoryViewsOnly && index === 0 && endpoint === 'rooms' ? { description:'Bright furnished room with natural light, reliable Wi-Fi and shared amenities.\n'.repeat(20)+'Full room description ends here.',image_urls:[accountDocumentImage(1),accountDocumentImage(2)] } : {}),
  }));
}

function response(url,request = {}) {
  const endpoint = new URL(url).pathname;
  if (currentRole === 'admin' && currentTab === 'overview' && overviewMode === 'empty' && ['/users','/boarding-houses/manage','/bookings'].some(path => endpoint.endsWith(path))) return [];
  if (endpoint.endsWith('/users')) return [...accounts,...extraMockUsers].map(account => mockInactiveUserIds.has(account.id) ? { ...account,is_active:false } : account);
  if (endpoint.endsWith('/users/deletion-check')) {
    const ids = new URL(url).searchParams.get('ids').split(',').map(Number);
    const checked = accounts.filter(account => ids.includes(account.id)).map(account => {
      const counts = userDeletionBlockedMode && account.id === 2 ? { properties:3,bookings:12,payments:4 } : {};
      return { ...account,is_active:mockInactiveUserIds.has(account.id) ? false : account.is_active,linkedRecords:Object.keys(counts),linkedRecordCounts:counts };
    });
    return { accounts:checked,canDelete:checked.every(account => !account.linkedRecords.length) };
  }
  if (/\/users\/\d+$/.test(endpoint) && request.method === 'PUT') {
    const id = Number(endpoint.split('/').at(-1)); mockInactiveUserIds.add(id); userAccountWrites.push({ id,body:JSON.parse(request.postData) });
    return { ...accounts.find(account => account.id === id),is_active:false };
  }
  if (endpoint.endsWith('/messages/conversations')) return request.method === 'POST' ? {id:1} : [{ id: 1, contact_id: 2, contact_name: currentRole === 'owner' ? 'Maria Santos' : owner.full_name, contact_role: currentRole === 'owner' ? 'tenant' : 'owner', last_message: 'Hello! Can I arrange a visit?', unread_count: 0, updated_at: '2026-10-02T08:00:00Z', recipient_last_read_id: 1 }];
  if (endpoint.endsWith('/messages/conversations/1/messages')) return [{ id: 1, sender_id: 2, body: 'Hello! Can I arrange a visit?', created_at: '2026-10-02T08:00:00Z', client_message_id: 'layout-message' }];
  if (endpoint.includes('/messages/')) return [];
  if (endpoint.endsWith('/boarding-houses/manage')) return adminPropertyRecords;
  if (/\/boarding-houses\/manage\/\d+/.test(endpoint)) {
    const id = Number(endpoint.match(/\/manage\/(\d+)/)[1]); const record = adminPropertyRecords.find(record => record.id === id);
    if (endpoint.endsWith('/deletion-check')) return { property:record,canDelete:id === 2,linkedRecordCounts:id === 2 ? {} : { rooms:2,bookings:3,payments:1 } };
    if (request.method === 'POST') { const body = JSON.parse(request.postData); propertyWrites.push({ id,method:request.method,body }); record.status = body.status; return record; }
    if (request.method === 'DELETE') { propertyWrites.push({ id,method:request.method,body:JSON.parse(request.postData) }); adminPropertyRecords = adminPropertyRecords.filter(record => record.id !== id); return null; }
  }
  if (endpoint.includes('/boarding-houses')) return roomFiltersOnly ? [{...property,name:'BHMS Main'},{...property,id:2,name:'ABL Sports Complex'}] : ownerRecords('properties', [property]);
  if (endpoint.includes('/rooms')) return roomFiltersOnly ? filterRoomFixtures : ownerRecords('rooms', capacityOnly ? rooms.map((room, index) => ({ ...room, capacity:5,leased_occupants:index === 0 ? 1 : index === 2 ? 0 : 5,available_slots:index === 0 ? 4 : index === 2 ? 5 : 0 })) : rooms);
  if (tenantBookingsOnly && /\/bookings\/\d+\/cancel$/.test(endpoint) && request.method === 'POST') {
    const id=Number(endpoint.split('/').at(-2));tenantCancellations.push({id,body:JSON.parse(request.postData)});return {...bookings[0],id,status:'cancelled'};
  }
  if (endpoint.includes('/bookings')) return tenantBookingsOnly ? ownerRecordsMode === 'empty' ? [] : Array.from({length:24},(_,i)=>({...bookings[i%bookings.length],id:i+1,owner_id:1,boarding_house_name:i===1?'prop_owner2':i===2?'Greenview Residences With A Longer Registered Building Name':property.name,room_thumbnail:i===0?tenantPreviewUrl:null,room_type:'bedspace',status:tenantCancellations.some(record=>record.id===i+1)?'cancelled':['pending','confirmed','completed','checked_in','rejected','cancelled'][i%6],length_of_stay_months:6,deposit_amount:500,notes:'Please provide a desk and confirm the included amenities.\n'.repeat(i===1?30:1)})) : bookings;
  if (endpoint.includes('/visits')) return visitDetailsOnly && visitDetailsLong ? visits.map((visit,index)=>index ? visit : {...visit,tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.email.address.for.visit.requests@example.com',boarding_house_name:property.name+' With A Longer Property Name',room_number:'North Wing Premium Room 101',message:'Please share the full viewing information and the included amenities.\n'.repeat(40)+'Full message ends here.'}) : visits;
  if (endpoint.endsWith('/payments/reminders')) return [rentReminder];
  if (endpoint.endsWith('/payments/options')) return [{ booking_id: 1, booking_reference: bookings[0].booking_reference, room_number: '101', boarding_house_name: property.name, monthly_rate: 1500, start_month: '2026-10', gcash_account_name: owner.full_name, gcash_number: '09171234567', gateway_ready: gatewayMode, gateway_test_mode: gatewayMode }, { booking_id: 99, booking_reference: 'BK-reminder-layout', room_number: '109', boarding_house_name: property.name, monthly_rate: 1800, start_month: '2026-10', gateway_ready: true, gateway_test_mode: true }];
  if (endpoint.endsWith('/payments/settings')) return [{ id: 1, name: property.name, gcash_account_name: owner.full_name, gcash_number: '09171234567' }];
  if (endpoint.endsWith('/payments/merchant-connection')) return { ownerId:1,connected:true,saved:true,source:'owner',mode:'test',verifiedAt:'2026-10-13T12:00:00Z',webhookUrl:'https://test.example/api/payments/webhooks/paymongo/1',canConfigure:true,liveAllowed:false };
  if (/\/payments\/\d+$/.test(endpoint)) return { ...payments[0], proof_image: property.permit_images[0] };
  if (endpoint.includes('/payments')) return ownerRecords('payments', payments);
  if (endpoint.endsWith('/leases') && request.method === 'POST') {
    const body = JSON.parse(request.postData); leaseWrites.push(body);
    const record = { ...leases[0], id: 90, tenant_email: body.tenantEmail, booking_reference: 'LS-MOCK', start_date: body.startDate, monthly_rate: body.monthlyRate };
    addedLeases.push(record); return record;
  }
  if (/\/leases\/\d+\/end$/.test(endpoint) && request.method === 'POST') {
    const id = Number(endpoint.split('/').at(-2));
    leaseEnds.push({ id, body: JSON.parse(request.postData) });
    const record = { ...(leaseOverrides.get(id) || leases[0]), id, status: 'ended', booking_status: 'completed', end_date: JSON.parse(request.postData).endDate };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+\/reactivate$/.test(endpoint) && request.method === 'POST') {
    const id = Number(endpoint.split('/').at(-2)), body = JSON.parse(request.postData);
    leaseReactivations.push({ id, body });
    const record = { ...(leaseOverrides.get(id) || leases[0]), id, status: 'active', booking_status: 'confirmed', end_date: body.endDate };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+$/.test(endpoint) && request.method === 'PUT') {
    const id = Number(endpoint.split('/').at(-1)), body = JSON.parse(request.postData); leaseEdits.push({ id, body });
    const record = { ...(leaseOverrides.get(id) || addedLeases.find(record => record.id === id) || leases.find(record => record.id === id)), monthly_rate: body.monthlyRate, deposit_amount: body.depositAmount, number_of_occupants: body.numberOfOccupants, end_date: body.endDate, notes: body.notes, edit_version: 'b'.repeat(32) };
    leaseOverrides.set(id, record); return record;
  }
  if (/\/leases\/\d+$/.test(endpoint) && request.method === 'DELETE') {
    const id = Number(endpoint.split('/').at(-1)); leaseDeletes.push({ id, body: JSON.parse(request.postData) }); deletedLeaseIds.add(id); return { deletedId: id };
  }
  if (endpoint.includes('/leases')) return ownerRecords('leases', [...addedLeases, ...leases]).map(record => leaseOverrides.get(record.id) || record).filter(record => !deletedLeaseIds.has(record.id));
  return [];
}

async function main() {
  assert(fs.existsSync(path.join(assets, 'index.html')), 'Build app-ui first.');
  fs.mkdirSync(artifacts, { recursive: true });
  const server = http.createServer((req, res) => {
    if(new URL(req.url,'http://localhost').pathname==='/tenant-preview.svg') {res.writeHead(200,{'Content-Type':'image/svg+xml'});res.end('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#efe6d5"/><path d="M0 112h160v48H0" fill="#c7b49a"/><rect x="94" y="18" width="50" height="60" rx="3" fill="#b6d9dc" stroke="#fff" stroke-width="5"/><rect x="15" y="79" width="110" height="42" rx="6" fill="#658e80"/><rect x="20" y="84" width="35" height="19" rx="5" fill="#fff"/><path d="M15 122v15m110-15v15" stroke="#725e4b" stroke-width="6"/></svg>');return;}
    const requested = path.resolve(assets, '.' + new URL(req.url, 'http://localhost').pathname);
    const file = requested.startsWith(assets + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile() ? requested : path.join(assets, 'index.html');
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.ico': 'image/x-icon' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  tenantPreviewUrl=origin+'/tenant-preview.svg';
  const portProbe = http.createServer();
  await new Promise((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
  const debugPort = portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bhms-responsive-'));
  const browser = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let socket;
  try {
    let targets;
    for (let i = 0; i < 100; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json(); if (targets.length) break; } catch {}
      await wait(100);
    }
    assert(targets?.length, 'Edge did not start.');
    socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    let sequence = 0;
    const pending = new Map();
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const errors = [];
    socket.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const request = pending.get(data.id);
        if (request) { clearTimeout(request.timer); pending.delete(data.id); data.error ? request.reject(new Error(data.error.message)) : request.resolve(data.result); }
      } else if (data.method === 'Fetch.requestPaused') {
        const { requestId, request } = data.params;
        const overviewFailure = currentRole === 'admin' && currentTab === 'overview' && overviewMode === 'error' && new URL(request.url).pathname.endsWith('/users');
        const roomConflict = request.method === 'POST' && new URL(request.url).pathname.endsWith('/rooms') && JSON.parse(request.postData || '{}').roomNumber === 'SERVER-DUPLICATE';
        send('Fetch.fulfillRequest', { requestId, responseCode: roomConflict ? 409 : overviewFailure ? 503 : 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }], body: Buffer.from(JSON.stringify(request.method === 'OPTIONS' ? {} : roomConflict ? { code:'DUPLICATE_ROOM_NUMBER',message:'This property already has a room with that room number.' } : overviewFailure ? { message:'Mock user data temporarily unavailable.' } : response(request.url,request))).toString('base64') }).catch((error) => {
          // Navigation can cancel a paused mock request before it is fulfilled.
          if (error.message !== 'Invalid InterceptionId.') errors.push(error.message);
        });
      } else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text);
    });
    await send('Page.enable');
    await send('DOM.enable'); await send('CSS.enable');
    await send('Runtime.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost:5000/*' }] });
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const ready = async (selector) => {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) { await wait(220); return; }
        await wait(50);
      }
      throw new Error(`Page did not render ${selector}`);
    };
    await send('Page.navigate', { url: origin });
    await ready('.home-page');
    const screenshot = async (name) => {
      const result = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artifacts, name + '.png'), Buffer.from(result.data, 'base64'));
    };
    const checkLeaseFeedback = async (selector, color) => {
      const root = (await send('DOM.getDocument')).root.nodeId;
      const { nodeId } = await send('DOM.querySelector', { nodeId: root, selector });
      for (const pseudo of ['hover','active']) {
        await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [pseudo] }); await wait(180);
        assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundColor`), color, selector+' must have '+pseudo+' background feedback');
      }
      await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); await wait(180);
    };
    const check = async (label) => {
      const layout = await evaluate(`(() => {
        const main = document.querySelector('.main-content');
        const shell = document.querySelector('.app-shell');
        const dialogs = [...document.querySelectorAll('.details-modal,.booking-card,.rules-modal,.public-room-modal,.filter-panel[role="dialog"],.user-action-menu,.admin-property-menu,.toolbar-panel,.lease-editor')];
        return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight,
          mainWidth: main?.clientWidth, mainHeight:main?.clientHeight, mainScrollHeight:main?.scrollHeight, mainOverflow:getComputedStyle(main || document.body).overflow, mainScrollWidth: main?.scrollWidth, shellHeight: shell?.getBoundingClientRect().height,
          outer:[document.body,document.querySelector('app-root'),document.querySelector('app-dashboard-page'),document.querySelector('app-dashboard'),shell,main].filter(Boolean).map(el => ({name:el.tagName,top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height,scroll:el.scrollHeight,overflow:getComputedStyle(el).overflow})),
          dialogs: dialogs.map(dialog => { const rect = dialog.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: dialog.clientWidth, scrollWidth: dialog.scrollWidth }; }) };
      })()`);
      assert(layout.documentWidth <= layout.width + 1, `${label}: page overflow ${JSON.stringify(layout)}`);
      if (layout.shellHeight) {
        assert(Math.abs(layout.shellHeight - layout.height) <= 1, `${label}: shell does not fill viewport`);
        if (layout.documentHeight > layout.height + 1) await screenshot('overflow-debug');
        assert(layout.documentHeight <= layout.height + 1, `${label}: dashboard causes browser-level vertical overflow ${JSON.stringify(layout)}`);
        assert(layout.mainScrollWidth <= layout.mainWidth + 1, `${label}: content overflow ${JSON.stringify(layout)}`);
      }
      for (const dialog of layout.dialogs) {
        if (dialog.left < 0 || dialog.right > layout.width+1 || dialog.top < 0 || dialog.bottom > layout.height+1) await screenshot('shortcut-overflow-debug');
        assert(dialog.left >= 0 && dialog.right <= layout.width + 1 && dialog.top >= 0 && dialog.bottom <= layout.height + 1, `${label}: dialog leaves viewport ${JSON.stringify(dialog)}`);
        assert(dialog.scrollWidth <= dialog.width + 1, `${label}: dialog horizontal overflow`);
      }
    };
    const checkRoomText = async (label) => {
      const clipped = await evaluate(`(() => {
        const failures = [];
        for (const [index,card] of [...document.querySelectorAll('.owner-room-card')].entries()) {
          const body = card.querySelector('.owner-room-body');
          const rows = [...body.children].filter(el=>getComputedStyle(el).display !== 'none');
          for (let i=1;i<rows.length;i++) {
            if (rows[i-1].getBoundingClientRect().bottom > rows[i].getBoundingClientRect().top+1 && getComputedStyle(body).display === 'flex') failures.push({index,reason:'Overlapping text rows'});
          }
          for (const selector of ['.room-property','h4']) {
            const el = body.querySelector(selector), rect = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el);
            const text = range.getBoundingClientRect();
            if (text.top < rect.top-1 || text.bottom > rect.bottom+1 || text.left < rect.left-1 || text.right > rect.right+1) failures.push({index,selector,reason:'Text clipped inside its row'});
          }
          if (body.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom+1) failures.push({index,reason:'Body outside card'});
        }
        return failures.slice(0,5);
      })()`);
      if (clipped.length) await screenshot('room-text-clipping-debug');
      assert.deepEqual(clipped,[],label+': room names, property names and text rows must remain readable');
    };
    const checkMobileFilters = async (label) => {
      const exists = await evaluate(`Boolean(document.querySelector('app-responsive-filters'))`);
      if (!exists) return;
      await evaluate(`document.querySelector('app-responsive-filters .filter-summary').click()`);
      await ready('.filter-panel[role="dialog"]');
      await check(label + ' filter sheet');
      const before = await evaluate(`document.querySelector('.filter-summary').textContent`);
      const field = await evaluate(`(() => { const panel = document.querySelector('.filter-panel[role="dialog"]'); const select = panel.querySelector('select'); if (!select) return false; select.selectedIndex = select.options.length - 1; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(100);
      if (field) assert.notEqual(await evaluate(`document.querySelector('.filter-summary').textContent`), before, label + ' summary must reflect selected filters');
      if (label === 'owner visits' && await evaluate('innerWidth === 390')) await screenshot('mobile-visit-filters');
      await evaluate(`document.querySelector('.filter-panel[role="dialog"] .filter-reset').click(); document.querySelector('.filter-panel[role="dialog"] .filter-show-results').click()`);
      await wait(100);
      assert(!(await evaluate(`Boolean(document.querySelector('.filter-panel[role="dialog"]'))`)), label + ' filters must close');
      if (await evaluate(`Boolean(document.querySelector('app-responsive-filters .filter-search-button'))`)) {
        await evaluate(`document.querySelector('app-responsive-filters .filter-search-button').click()`);
        await ready('.filter-panel[role="dialog"]');
        assert(await evaluate(`document.activeElement?.type === 'search'`), label + ' search button must focus search');
        await evaluate(`document.querySelector('.filter-panel[role="dialog"] .filter-close').click()`);
        await wait(50);
      }
    };
    let checks = 0;
    const shortLaptopSizes = [[1366,625],[1280,600],[1536,695],[1024,600],[1366,560]];
    const screenSizes = process.argv.includes('--phones-only') ? [[390,844],[320,568]] : process.argv.includes('--phone-landscape-only') ? [[844,390]] : process.argv.includes('--small-phone-only') ? [[320,568]] : process.argv.includes('--short-laptops') ? shortLaptopSizes : process.argv.includes('--laptop-only') ? [[1024,768]] : [[844,390],[1920,1080],[1440,900],[1024,768],[850,700],[768,1024],[390,844],[320,568],...(overviewOnly ? shortLaptopSizes : [])];
    for (const [width, height] of screenSizes) {
      tenantCancellations=[];
      leaseWrites = []; addedLeases = []; leaseDeletes = []; leaseEnds = []; leaseReactivations = []; leaseEdits = []; leaseOverrides = new Map(); deletedLeaseIds = new Set();
      mockInactiveUserIds.clear(); userAccountWrites = []; userDeletionBlockedMode = false; extraMockUsers = [];
      adminPropertyRecords = adminProperties.map(record => ({ ...record })); propertyWrites = [];
      overviewMode = 'normal';
      await evaluate(`localStorage.removeItem('bhms:admin:1:users-seen-ids')`);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 850 });
      if(tenantBookingsOnly){
        currentRole='tenant';currentTab='bookings';ownerRecordsMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,id:2,role:'tenant',full_name:'Maria Santos'}))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-row');
        await check(`tenant booking list ${width}x${height}`);checks++;
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),24,'Tenant history must include accepted and completed bookings');
        const tenantRegion=await evaluate(`(() => {const region=document.querySelector('.tenant-booking-records'),img=document.querySelector('.tenant-booking-thumbnail img');return {height:region.clientHeight,scroll:region.scrollHeight,bottom:region.getBoundingClientRect().bottom,width:region.clientWidth,scrollWidth:region.scrollWidth,photoLoaded:img.complete&&img.naturalWidth>0};})()`);
        assert(tenantRegion.height>80&&tenantRegion.scroll>tenantRegion.height&&tenantRegion.bottom<=height&&tenantRegion.scrollWidth<=tenantRegion.width+1&&tenantRegion.photoLoaded,'Tenant records must scroll internally and show the room preview without horizontal overflow: '+JSON.stringify(tenantRegion));
        assert(await evaluate(`document.querySelectorAll('.tenant-booking-actions .tenant-danger').length===4&&document.querySelectorAll('.tenant-booking-actions .tenant-message').length===20`),'Only pending requests should have Cancel, while accepted/history records allow messaging');
        assert(await evaluate(`(() => {const row=document.querySelector('.tenant-booking-row'),title=row.querySelector('.tenant-property-link').getBoundingClientRect(),ref=row.querySelector('.tenant-booking-reference').getBoundingClientRect();return title.top<ref.top&&getComputedStyle(row.querySelector('.tenant-booking-rate')).textAlign==='right';})()`),'Property identity should be primary and rent should remain right aligned');
        if([1440,390,320,844].includes(width))await screenshot(`tenant-bookings-${width}`);
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='completed';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),4);
        await evaluate(`document.querySelector('.tenant-booking-filters select').value='all';document.querySelector('.tenant-booking-filters select').dispatchEvent(new Event('change',{bubbles:true}));`);await wait(80);
        await evaluate(`document.querySelectorAll('.tenant-booking-actions .tenant-action')[2].click()`);await ready('.tenant-booking-dialog');
        await check(`tenant booking details ${width}x${height}`);checks++;
        assert(await evaluate(`(() => {const dialog=document.querySelector('.tenant-booking-dialog'),body=dialog.querySelector('.tenant-booking-dialog-body'),footer=dialog.querySelector('footer').getBoundingClientRect();return dialog.scrollHeight<=dialog.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&body.textContent.includes('Please provide a desk')&&document.activeElement.classList.contains('tenant-booking-close');})()`),'Full booking details must keep notes, focus and visible actions within a compact dialog');
        await evaluate(`document.querySelector('.tenant-view-lease').click()`);await wait(80);
        await check(`tenant lease details ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.tenant-booking-dialog').textContent.includes('LEASE DETAILS')&&document.querySelector('.tenant-booking-dialog').textContent.includes('Current property rules')`),'Tenants must see the actual linked lease details');
        if([1440,390,320].includes(width))await screenshot(`tenant-booking-lease-details-${width}`);
        await evaluate(`document.querySelector('.tenant-booking-close').click();document.querySelector('.tenant-booking-actions .tenant-danger').click()`);await ready('.tenant-cancel-confirm');
        await check(`tenant cancellation confirmation ${width}x${height}`);checks++;
        assert.equal(tenantCancellations.length,0);assert(await evaluate(`document.activeElement.classList.contains('tenant-cancel-keep')`),'Cancellation must focus the safe option');
        if([1440,390,320].includes(width))await screenshot(`tenant-booking-cancel-${width}`);
        await evaluate(`document.querySelector('.tenant-cancel-keep').click()`);await wait(80);assert.equal(tenantCancellations.length,0);
        await evaluate(`document.querySelector('.tenant-booking-dialog footer .tenant-danger').click()`);await ready('.tenant-cancel-confirm');
        await evaluate(`document.querySelector('.tenant-cancel-confirm').click()`);await ready('app-tenant-bookings:not(:has(.tenant-booking-dialog))');
        assert.deepEqual(tenantCancellations,[{id:1,body:{confirmCancellation:true}}]);assert.equal(await evaluate(`document.querySelector('.tenant-booking-row .tenant-status').textContent`),'Cancelled');assert.equal(await evaluate(`document.querySelectorAll('.tenant-booking-row').length`),24,'Cancellation must retain the historical record');
        await evaluate(`document.querySelector('.tenant-booking-actions .tenant-message').click()`);await ready('.messenger');
        assert(await evaluate(`location.search.includes('conversation=1')`),'Message owner must open the real conversation');
        ownerRecordsMode='empty';await send('Page.navigate',{url:origin+'/dashboard?tab=bookings'});await ready('.tenant-booking-empty');await check(`tenant empty bookings ${width}x${height}`);checks++;
        assert(await evaluate(`document.querySelector('.tenant-booking-records').clientHeight>80`),'Empty booking records must still fill the remaining card area');
        console.log(`Passed tenant booking layout, filters, details, linked lease, cancellation and messaging: ${width}x${height}`);continue;
      }
      if (leasesOnly) {
        currentRole = 'owner'; currentTab = 'leases'; ownerRecordsMode = 'many';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate', { url: origin + '/dashboard?tab=leases' }); await ready('.owner-leases-table .lease-record');
        await check(`owner leases ${width}x${height}`); checks++;
        assert(await evaluate(`document.querySelectorAll('.lease-filter-bar > label').length===4&&!document.querySelector('.lease-filter-bar input[type="date"]')`),'Lease filters must replace both date inputs with one room selector');
        if(width<=700){await evaluate(`document.querySelector('app-owner-leases .filter-summary').click()`);await ready('.filter-panel[role="dialog"]');}
        await evaluate(`(() => {const field=document.querySelector('[name="lease-room-filter"]');field.value='id:2';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(80);
        assert(await evaluate(`(() => {const rows=[...document.querySelectorAll('.owner-lease-desktop-table tbody .lease-record')];return rows.length>0&&rows.length<60&&rows.every(row=>row.children[1].querySelector('strong').textContent==='Room 102');})()`),'Room selection must filter records by the actual room ID');
        await evaluate(`(() => {const field=document.querySelector('[name="lease-room-filter"]');field.value='all';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);await wait(80);
        if(width<=700){await evaluate(`document.querySelector('app-owner-leases .filter-show-results').click()`);await wait(80);}
        assert(await evaluate(`(() => {const title=document.querySelector('app-owner-leases .card-heading > div').getBoundingClientRect(),button=document.querySelector('app-owner-leases .dashboard-add-button').getBoundingClientRect();return button.left>=title.right && button.top<=title.bottom;})()`), 'Add lease must stay at the top right beside the title, including mobile');
        if (width===844) await screenshot('owner-leases-landscape');
        const leaseLayout = await evaluate(`(() => { const list=document.querySelector('.owner-leases-table'),r=list.getBoundingClientRect(),button=document.querySelector('app-owner-leases .dashboard-add-button').getBoundingClientRect(); return {height:list.clientHeight,scroll:list.scrollHeight,width:list.clientWidth,scrollWidth:list.scrollWidth,bottom:r.bottom,buttonTop:button.top,buttonBottom:button.bottom}; })()`);
        assert(leaseLayout.height>80 && leaseLayout.scroll>leaseLayout.height && leaseLayout.bottom<=height+1 && leaseLayout.buttonTop>=0 && leaseLayout.buttonBottom<=height && (width<=850 || leaseLayout.scrollWidth<=leaseLayout.width+1), 'Lease records must scroll internally with no desktop horizontal overflow and keep Add lease visible: '+JSON.stringify(leaseLayout));
        assert(await evaluate(`(() => { const row=document.querySelector('tbody .lease-record'); return row.children[1].querySelector('strong').textContent==='Room 101' && getComputedStyle(row.children[3]).textAlign==='right'; })()`), 'Room-first hierarchy and numeric alignment must be preserved');
        if(width>850) assert(await evaluate(`(() => {const table=document.querySelector('.owner-lease-desktop-table'),headers=table.querySelectorAll('th'),rows=[...table.querySelectorAll('tbody .lease-record')];return rows.every(row=>{const rate=row.querySelector('.lease-amount'),due=row.querySelector('.lease-due'),a=rate.querySelector('strong').getBoundingClientRect(),b=due.querySelector('strong').getBoundingClientRect();return Math.abs(a.top-b.top)<1&&Math.abs(a.height-b.height)<1&&b.left-a.right>=24&&getComputedStyle(rate).paddingRight===getComputedStyle(headers[3]).paddingRight&&getComputedStyle(due).paddingLeft===getComputedStyle(headers[4]).paddingLeft;});})()`),'Desktop rent and payment schedule must align their primary values, preserve header alignment, and have a clear column gutter');
        if ([1440,390,320].includes(width)) await screenshot(`owner-leases-${width}`);
        await evaluate(`document.querySelector('app-owner-leases .dashboard-add-button').click()`); await ready('.lease-editor');
        await check(`add lease ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const editor=document.querySelector('.lease-editor'),body=editor.querySelector('.lease-editor-body'),footer=editor.querySelector('footer').getBoundingClientRect();return editor.scrollHeight<=editor.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&document.activeElement.id==='lease-tenant-email';})()`), 'Editor must focus tenant email and keep its footer in view while fields scroll internally');
        if ([1440,390,320].includes(width)) await screenshot(`owner-add-lease-${width}`);
        await evaluate(`(() => { const values={tenantEmail:'maria.santos@example.com',roomId:'1',startDate:'2026-10-10',monthlyRate:'1500',depositAmount:'0',occupants:'1'};for(const [name,value] of Object.entries(values)){const field=document.querySelector('.lease-editor [name="'+name+'"]');field.value=value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.lease-agreement input').click();document.querySelector('.lease-editor').requestSubmit(); })()`);
        await ready('.lease-success'); assert.equal(leaseWrites.length, 1); assert.equal(leaseWrites[0].termsConfirmed, true);
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-editor'))`), false);
        await evaluate(`(() => {const button=[...document.querySelectorAll('.lease-view-button')].find(el=>el.getClientRects().length);button.click();})()`); await ready('.lease-details-modal');
        await check(`lease details ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.lease-details-modal'),body=card.querySelector('.lease-details-body'),footer=card.querySelector('.lease-details-footer').getBoundingClientRect();return card.clientWidth<=760&&card.scrollHeight<=card.clientHeight+1&&body.clientHeight>0&&body.scrollWidth<=body.clientWidth+1&&footer.bottom<=innerHeight&&document.activeElement.classList.contains('lease-details-close');})()`), 'Details must be compact, focusable and internally scrollable with a visible footer');
        const detailText = await evaluate(`document.querySelector('.lease-details-modal').textContent`);
        for (const text of ['Maria Santos','Estancia','09171234567','Open ended','No smoking.','Please provide a desk.','Received','Pending']) assert(detailText.includes(text), 'Lease details must retain '+text);
        if ([1440,390,320].includes(width)) await screenshot(`owner-lease-details-compact-${width}`);
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-delete-trigger'))`), false, 'Active leases cannot be deleted');
        await checkLeaseFeedback('.lease-edit-trigger','rgb(213, 229, 221)');
        await checkLeaseFeedback('.lease-payments-trigger','rgb(186, 221, 201)');
        await evaluate(`document.querySelector('.lease-edit-trigger').click()`); await ready('.lease-editor-modal [name="leaseMonthlyRate"]');
        await check(`edit lease ${width}x${height}`); checks++;
        assert(await evaluate(`innerWidth>700||[...document.querySelectorAll('.lease-editor-modal button')].every(button=>button.getBoundingClientRect().height>=44)`),'Mobile edit actions must remain comfortably tappable');
        assert(await evaluate(`(() => {const modal=document.querySelector('.lease-editor-modal'),body=modal.querySelector('.lease-edit-body'),footer=modal.querySelector('footer').getBoundingClientRect();return document.querySelector('.lease-details-modal').inert&&modal.scrollHeight<=modal.clientHeight+1&&body.clientHeight>0&&footer.bottom<=innerHeight&&document.activeElement.name==='leaseMonthlyRate';})()`),'Lease edit fields must scroll internally and keep actions in view with inert background details');
        await evaluate(`(() => {const field=document.querySelector('[name="leaseMonthlyRate"]');field.value='1800';field.dispatchEvent(new Event('input',{bubbles:true}));})()`); await wait(50);
        if([1440,390,320].includes(width))await screenshot(`owner-edit-lease-${width}`);
        await evaluate(`document.querySelector('.lease-edit-review').click()`); await ready('.lease-edit-save');
        await check(`edit lease confirmation ${width}x${height}`); checks++;
        assert.equal(leaseEdits.length,0,'Reviewing changes must not save the lease');
        assert(await evaluate(`document.querySelector('.lease-change-list').textContent.includes('1,800.00')&&document.querySelector('.lease-change-list').textContent.includes('1,500.00')`),'Confirmation must display the old and new rent');
        if([1440,390,320].includes(width))await screenshot(`owner-edit-lease-confirmation-${width}`);
        await checkLeaseFeedback('.lease-edit-back','rgb(213, 229, 221)');
        await checkLeaseFeedback('.lease-edit-save','rgb(186, 221, 201)');
        await evaluate(`document.querySelector('.lease-edit-back').click()`); await ready('.lease-edit-review'); assert.equal(leaseEdits.length,0);
        await evaluate(`document.querySelector('.lease-edit-review').click()`); await ready('.lease-edit-save');
        await evaluate(`document.querySelector('.lease-edit-save').click()`); await ready('.lease-details-modal:not([inert])');
        assert.equal(leaseEdits.length,1); assert.deepEqual(leaseEdits[0].body,{confirmEdit:true,expectedVersion:'a'.repeat(32),monthlyRate:1800,depositAmount:1500,numberOfOccupants:1,endDate:null,notes:'Please provide a desk.'});
        assert(await evaluate(`document.querySelector('.lease-key-metrics').textContent.includes('1,800.00')&&!document.querySelector('.lease-editor-modal')`),'Saved edits must update the details and close the editor');
        await evaluate(`document.querySelector('.lease-end-trigger').click()`); await ready('.lease-end-confirmation');
        assert.equal(leaseEnds.length,0,'Opening End lease must not change the lease');
        assert(await evaluate(`document.querySelector('.lease-end-confirmation').textContent.includes('Are you sure you want to end this lease?')`),'End lease must display a clear confirmation message');
        await check(`end lease confirmation ${width}x${height}`); checks++;
        if([1440,390,320].includes(width))await screenshot(`owner-lease-end-confirmation-${width}`);
        await evaluate(`document.querySelector('.lease-end-cancel').click()`);await wait(80);assert.equal(leaseEnds.length,0);
        await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
        await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`); await ready('.lease-delete-trigger');
        await evaluate(`document.querySelector('.lease-reactivate-trigger').click()`);await ready('.lease-reactivate-confirmation');
        await check(`reactivate lease confirmation ${width}x${height}`);checks++;
        assert.equal(leaseReactivations.length,0);
        assert(await evaluate(`(() => {const button=document.querySelector('.lease-reactivate-cancel'),r=button.getBoundingClientRect();return document.activeElement===button&&r.top>=0&&r.bottom<=innerHeight;})()`),'Reactivation confirmation must keep cancellation visible and focused');
        if([1440,390,320].includes(width))await screenshot(`owner-lease-reactivate-confirmation-${width}`);
        await evaluate(`document.querySelector('.lease-reactivate-cancel').click()`);await wait(80);assert.equal(leaseReactivations.length,0);
        await evaluate(`document.querySelector('.lease-reactivate-trigger').click()`);await ready('.lease-reactivate-confirmation');
        await evaluate(`(() => {const input=document.querySelector('.lease-reactivate-confirmation input');input.value='2099-01-01';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.lease-reactivate-confirm').click();})()`);await ready('.lease-end-trigger');
        assert.equal(leaseReactivations.length,1);assert.deepEqual(leaseReactivations[0].body,{confirmReactivation:true,endDate:'2099-01-01'});
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-delete-trigger'))`),false,'Reactivated leases must no longer offer deletion');
        await evaluate(`document.querySelector('.lease-end-trigger').click()`);await ready('.lease-end-confirmation');
        await evaluate(`document.querySelector('.lease-end-confirmation .reject').click()`);await ready('.lease-delete-trigger');
        const endedActions = await evaluate(`(() => {const footer=document.querySelector('.lease-normal-actions'),remove=footer.querySelector('.lease-delete-trigger'),a=footer.getBoundingClientRect(),b=remove.getBoundingClientRect();return {width:innerWidth,left:a.left,right:a.right,deleteLeft:b.left,deleteRight:b.right,height:b.height,buttons:[...footer.querySelectorAll('button')].map(el=>({text:el.textContent.trim(),left:el.getBoundingClientRect().left,top:el.getBoundingClientRect().top,right:el.getBoundingClientRect().right,flex:getComputedStyle(el).flex}))};})()`);
        if ([390,320].includes(width)) await screenshot(`owner-ended-lease-full-width-delete-${width}`);
        assert(!endedActions.buttons.some(button=>button.text==='Close')&&(width>700||(Math.abs(endedActions.left-endedActions.deleteLeft)<1&&Math.abs(endedActions.right-endedActions.deleteRight)<1&&endedActions.height>=44)),'Mobile Delete must fill the final row with no unused space on its right: '+JSON.stringify(endedActions));
        await checkLeaseFeedback('.lease-delete-trigger','rgb(172, 51, 65)');
        if([390,320].includes(width))await screenshot(`owner-ended-lease-full-width-delete-${width}`);
        await evaluate(`document.querySelector('.lease-details-close').click()`);
        if(width>850){
          assert(await evaluate(`(() => {const action=document.querySelector('.owner-lease-desktop-table .lease-delete-button').parentElement,buttons=[...action.querySelectorAll('button')],a=buttons[0].getBoundingClientRect(),b=buttons[1].getBoundingClientRect(),cell=action.closest('td').getBoundingClientRect();return Math.abs(a.top-b.top)<1&&a.height===b.height&&a.right<=b.left&&b.right<=cell.right&&buttons.every(button=>button.hasAttribute('aria-label')&&button.querySelector('svg'));})()`),'Desktop actions must be aligned, evenly sized, labelled and contained in one row');
          assert(await evaluate(`(() => {const badge=document.querySelector('.owner-lease-desktop-table [data-state="overdue"]'),style=getComputedStyle(badge);return badge.clientHeight<=parseFloat(style.lineHeight)+parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+1;})()`),'Short payment badges must not split words across lines on compact desktops');
          if([1440,1920,1024].includes(width))await screenshot(`owner-lease-desktop-actions-${width}`);
        }
        await evaluate(`(() => {const button=[...document.querySelectorAll('.lease-delete-button')].find(el=>el.getClientRects().length);button.click();})()`); await ready('.lease-delete-confirmation');
        await check(`delete ended lease confirmation ${width}x${height}`); checks++;
        await checkLeaseFeedback('.lease-delete-confirm','rgb(172, 51, 65)');
        await checkLeaseFeedback('.lease-delete-cancel','rgb(213, 229, 221)');
        assert.equal(leaseDeletes.length,0,'Opening confirmation must never delete a lease');
        assert(await evaluate(`(() => {const button=document.querySelector('.lease-delete-cancel'),r=button.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&document.activeElement===button;})()`),'The safe cancel action must remain visible and receive focus');
        if ([1440,390,320].includes(width)) await screenshot(`owner-lease-delete-confirmation-${width}`);
        await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
        assert(await evaluate(`Boolean(document.querySelector('.lease-details-modal'))&&!document.querySelector('.lease-delete-confirmation')`),'Escape must cancel deletion while retaining lease details');
        await evaluate(`document.querySelector('.lease-delete-trigger').click()`); await ready('.lease-delete-confirmation');
        await evaluate(`document.querySelector('.lease-delete-confirm').click()`); await ready('app-dashboard:not(:has(.lease-details-modal)) .owner-leases-table');
        assert.equal(leaseDeletes.length,1); assert.deepEqual(leaseDeletes[0].body,{confirmDeletion:true});
        assert.equal(await evaluate(`Boolean(document.querySelector('.lease-details-modal'))`),false);
        assert.equal(await evaluate(`document.querySelectorAll('.lease-delete-button').length`),0);
        assert.equal(await evaluate(`document.querySelector('.notice').textContent.includes('payment history were kept')`),true);
        // Long names, references and written content must never escape the card.
        ownerRecordsMode = 'normal';
        leaseOverrides.set(2,{...leases[1],tenant_name:'Maria Santos With A Longer Registered Full Name',tenant_email:'maria.santos.with.a.long.registered.email.address@example.com',room_number:'North Wing Premium Room 102',booking_reference:'BK-1790702371234567-LONG-REFERENCE',notes:'Full tenancy notes and special requests.\n'.repeat(40)+'Full notes end here.',property_rules:'Please follow the property rules and quiet hours.\n'.repeat(30)+'Full rules end here.'});
        await send('Page.navigate',{url:origin+'/dashboard?tab=leases'}); await ready('.owner-leases-table .lease-record');
        await evaluate(`(() => {const row=[...document.querySelectorAll('.lease-record')].find(el=>el.getClientRects().length&&el.getAttribute('aria-label').startsWith('View lease 2 for'));row.click();})()`); await ready('.lease-details-modal');
        await check(`long lease details ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const card=document.querySelector('.lease-details-modal'),body=card.querySelector('.lease-details-body');return card.scrollHeight<=card.clientHeight+1&&body.scrollHeight>body.clientHeight&&body.scrollWidth<=body.clientWidth+1&&body.textContent.includes('Full notes end here.')&&body.textContent.includes('Full rules end here.');})()`),'Full written content must remain available in the internally scrolling details body');
        await evaluate(`document.querySelector('.lease-details-close').click()`);
        ownerRecordsMode = 'empty'; await send('Page.navigate', { url: origin + '/dashboard?tab=leases' }); await ready('.owner-leases-table .empty');
        await check(`empty leases ${width}x${height}`); checks++;
        assert(await evaluate(`document.querySelector('.owner-leases-table').clientHeight>80`), 'Empty lease card must keep the remaining-height record area');
        console.log(`Passed lease list, creation, compact details, ended-only deletion and empty state: ${width}x${height}`);
        continue;
      }
      if (visitDetailsOnly) {
        for (const role of ['owner','tenant']) {
          visitDetailsLong=false;
          currentRole=role; currentTab='visits'; ownerRecordsMode='normal';
          await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role}))});`);
          await send('Page.navigate',{url:origin+'/dashboard?tab=visits'}); await ready(role==='owner'?'.visit-tenant-link':'.tenant-visit-view');
          await evaluate(`document.querySelector('${role==='owner'?(width<=700?'.visit-mobile-title':'.visit-tenant-link'):(width<=700?'.tenant-visit-mobile-list .tenant-visit-view':'.tenant-visits-table .tenant-visit-view')}').click()`);
          await ready('.visit-details-modal');
          await check(`${role} visit details ${width}x${height}`); checks++;
          if ([1440,390,320].includes(width)) await screenshot(`${role}-visit-details-${process.argv.includes('--baseline')?'before':'after'}-${width}`);
          if (!process.argv.includes('--baseline') && role==='owner' && width<=850) {
            const compactLayout=await evaluate(`(() => {const modal=document.querySelector('.owner-visit-details'),body=modal.querySelector('.visit-detail-body'),footer=modal.querySelector('.visit-detail-footer');return {height:modal.clientHeight,scroll:modal.scrollHeight,rectHeight:modal.getBoundingClientRect().height,bottom:modal.getBoundingClientRect().bottom,footerBottom:footer.getBoundingClientRect().bottom,bodyHeight:body.clientHeight,buttons:[...footer.querySelectorAll('button')].map(el=>({height:el.getBoundingClientRect().height,minHeight:getComputedStyle(el).minHeight,transform:getComputedStyle(el).transform}))};})()`);
            assert(compactLayout.scroll<=compactLayout.height+1&&compactLayout.rectHeight<=Math.min(720,height-16)+1&&compactLayout.footerBottom<=compactLayout.bottom+1&&compactLayout.bodyHeight>0&&compactLayout.buttons.every(button=>button.height>=44),'Mobile owner details must be compact, internally scrollable and keep touch actions visible: '+JSON.stringify(compactLayout));
            const text=await evaluate(`document.querySelector('.owner-visit-details').textContent`);
            for(const fact of ['Maria Santos','maria.santos@example.com',property.name,'101','Oct 5, 2026','2:00 PM','Pending','I would like to view this room.','Message tenant','Approve visit','Decline visit']) assert(text.includes(fact),'Visit details must retain '+fact);
            visitDetailsLong=true; await send('Page.reload'); await ready('.visit-tenant-link');
            await evaluate(`document.querySelector('${width<=700?'.visit-mobile-title':'.visit-tenant-link'}').click()`); await ready('.owner-visit-details');
            const longLayout=await evaluate(`(() => {const modal=document.querySelector('.owner-visit-details'),body=modal.querySelector('.visit-detail-body'),footer=modal.querySelector('.visit-detail-footer');return {height:modal.clientHeight,scroll:modal.scrollHeight,bodyHeight:body.clientHeight,bodyScroll:body.scrollHeight,footerTop:footer.getBoundingClientRect().top,email:modal.querySelector('.visit-detail-email strong').textContent,message:modal.querySelector('.booking-notes p').textContent};})()`);
            assert(longLayout.scroll<=longLayout.height+1&&longLayout.bodyScroll>longLayout.bodyHeight&&longLayout.email==='maria.santos.with.a.long.email.address.for.visit.requests@example.com'&&longLayout.message.endsWith('Full message ends here.'),'Long contact details and the full message must remain available without overflowing the dialog');
            await evaluate(`document.querySelector('.owner-visit-details .visit-detail-body').scrollTop=10000`); await wait(60);
            assert.equal(await evaluate(`document.querySelector('.owner-visit-details .visit-detail-footer').getBoundingClientRect().top`),longLayout.footerTop,'Scrolling long messages must not move the action buttons');
            await check(`long owner visit details ${width}x${height}`); checks++;
            if([390,320].includes(width)) await screenshot(`owner-visit-details-long-${width}`);
            await evaluate(`document.querySelector('.owner-visit-details > .modal-close').click()`); await wait(60);
            assert(await evaluate(`!document.querySelector('.visit-details-modal')`),'Close must dismiss the compact details card');
          }
        }
        console.log(`PASS ${width}x${height}: owner and tenant visit details`); continue;
      }
      if (roomFiltersOnly) {
        currentRole='owner'; currentTab='rooms'; ownerRecordsMode='normal';
        await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(owner))});`);
        await send('Page.navigate',{url:origin+'/dashboard?tab=rooms'}); await ready('.owner-room-card');
        const countRooms = () => evaluate(`document.querySelectorAll('.owner-room-card').length`);
        const set = async (name,value) => {
          await evaluate(`(() => { const input=document.querySelector('[name="${name}"]'); if(input.type==='checkbox'){input.checked=${JSON.stringify(value)};}else input.value=${JSON.stringify(String(value))}; input.dispatchEvent(new Event(input.tagName==='SELECT'||input.type==='checkbox'?'change':'input',{bubbles:true})); })()`); await wait(100);
        };
        const reset = async () => { await evaluate(`document.querySelector('app-room-inventory-filters .room-filter-clear').click()`); await wait(100); };
        assert.equal(await countRooms(),24);
        await check(`owner room filters ${width}x${height}`); checks++;
        if ([1440,390,320].includes(width)) await screenshot(`owner-room-filters-${width}`);
        if (width<=700) { await evaluate(`document.querySelector('app-room-inventory-filters .filter-search-button').click()`); await ready('.filter-panel[role="dialog"]'); assert(await evaluate(`document.activeElement.name==='inventorySearch'`),'Mobile search shortcut must focus the search field'); }
        await set('inventorySearch','bhms 101'); assert.equal(await countRooms(),6); await reset();
        for (const [availability,expected] of [['vacant',6],['partial',12],['full',6]]) { await set('inventoryAvailability',availability); assert.equal(await countRooms(),expected); }
        await reset(); await set('inventoryMinSlots',2); assert.equal(await countRooms(),12);
        await set('inventoryAvailability','partial'); assert.equal(await countRooms(),6); await reset();
        await set('inventoryProperty','2'); assert.equal(await countRooms(),12);
        await set('inventoryType','double'); assert.equal(await countRooms(),6); await reset();
        for (const [sort,prefix] of [['price-asc','202-'],['price-desc','201-'],['occupancy-asc','101-'],['occupancy-desc','201-'],['name','101-']]) {
          await set('inventorySort',sort); assert(await evaluate(`document.querySelector('.owner-room-card h4').textContent.includes('${prefix}')`),'Sort order must apply instantly');
        }
        await reset(); await evaluate(`document.querySelector('.room-financial-filters').open=true`); await wait(100);
        await set('inventoryMinPrice',1500); await set('inventoryMaxPrice',3000); assert.equal(await countRooms(),12);
        await set('inventoryMinPriceSlider',4000); assert(await evaluate(`document.querySelector('[name="inventoryMinPrice"]').value==='3000'`),'Minimum price handle cannot cross maximum');
        await reset(); await set('inventoryMinPriceSlider',1500); await set('inventoryMaxPriceSlider',3000); assert.equal(await countRooms(),12);
        for (const [name,key,expected] of [['inventoryMinPriceSlider','ArrowRight','1501'],['inventoryMaxPriceSlider','ArrowLeft','2999']]) {
          await evaluate(`document.querySelector('[name="${name}"]').focus()`);
          await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key}); await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key}); await wait(80);
          assert.equal(await evaluate(`document.querySelector('[name="${name}"]').value`),expected,'Both price handles must support keyboard adjustment');
        }
        await reset(); await set('inventoryFreeWifi',true); assert.equal(await countRooms(),12);
        await set('inventoryUtilities',true); assert.equal(await countRooms(),6);
        await check(`expanded room filters ${width}x${height}`); checks++;
        if ([1440,390,320].includes(width)) await screenshot(`owner-room-financial-filters-${width}`);
        await reset(); await set('inventorySearch','room that does not exist'); await ready('.owner-room-empty');
        assert(await evaluate(`document.querySelector('.owner-room-empty').textContent.includes('No matching rooms')`),'No-match results must differ from an empty inventory');
        if(width<=700){await evaluate(`document.querySelector('.filter-show-results').click()`);await wait(70);}
        await evaluate(`document.querySelector('.owner-room-empty button').click()`); await wait(100); assert.equal(await countRooms(),24);
        await evaluate(`document.querySelector('.room-financial-filters').open=false;document.querySelector('.owner-view-toggle [aria-label="List view"]').click()`); await wait(100);
        await checkRoomText(`filtered room list ${width}`); await check(`filtered room list ${width}x${height}`); checks++;
        assert(await evaluate(`(() => {const grid=document.querySelector('.owner-room-grid');grid.scrollTop=150;return grid.scrollTop>0;})()`),'Room records must still scroll internally');
        currentTab='properties';
        await send('Page.navigate',{url:origin+'/dashboard?tab=properties'}); await ready('.manage-rooms-button');
        await evaluate(`document.querySelectorAll('.manage-rooms-button')[1].click()`); await ready('app-room-inventory-filters');
        assert.equal(await countRooms(),12,'Manage rooms must show only the selected property rooms');
        assert(await evaluate(`document.querySelector('[name="inventoryProperty"]').value==='2' && [...document.querySelectorAll('.owner-room-card .room-property')].every(el=>el.textContent.includes('ABL Sports Complex')) && !document.querySelector('.room-details-modal')`),'Manage rooms must select the property filter without opening property details');
        await check(`Manage property rooms ${width}x${height}`); checks++;
        console.log(`PASS ${width}x${height}: room search, filters, price handles, inclusions and sorting`);
        continue;
      }
      if (capacityOnly) {
        for (const [role,route,card,detail] of [
          ['owner','/dashboard?tab=rooms','.owner-room-card','.owner-room-details'],
          ['tenant','/browse','.tenant-browse .room-card','.room-details-card'],
          ['guest','/','.home-room-card','.public-room-modal'],
        ]) {
          currentRole = role; currentTab = role === 'owner' ? 'rooms' : ''; ownerRecordsMode = 'normal';
          await evaluate(role === 'guest' ? `localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');` : `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ ...owner,role }))});`);
          await send('Page.navigate',{ url:origin+route }); await ready(card);
          if (role === 'owner') { await evaluate(`document.querySelector('.owner-view-toggle [aria-label="Grid view"]').click()`); await wait(80); }
          const ratios = await evaluate(`[...document.querySelectorAll('${card} .room-capacity-value')].map(el=>el.textContent.trim())`);
          assert(ratios[0].includes('4 / 5') && ratios[1].includes('0 / 5') && ratios[2].includes('5 / 5'),'Each view must show remaining/total slots, including full and vacant rooms');
          const indicators = await evaluate(`[...document.querySelectorAll('${card} app-room-capacity')].slice(0,3).map(el=>({status:el.querySelector('.capacity-pill').textContent,caption:el.querySelector('.room-capacity-caption').textContent,occupied:el.querySelector('[role="meter"]').getAttribute('aria-valuenow'),width:el.querySelector('.capacity-fill').style.width}))`);
          assert.deepEqual(indicators,[{status:'Partial',caption:'4 of 5 slots available',occupied:'1',width:'20%'},{status:'Full',caption:'0 slots available',occupied:'5',width:'100%'},{status:'Vacant',caption:'5 of 5 slots available',occupied:'0',width:'0%'}],'The bar must measure occupied slots while the label and caption show available slots');
          assert(await evaluate(`[...document.querySelectorAll('${card}')].every(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1)`),'Capacity captions must not overflow cards');
          await check(`${role} capacity cards ${width}x${height}`); checks++;
          if (role === 'owner') await checkRoomText(`capacity cards ${width}x${height}`);
          if (role === 'owner' && [1440,390,320].includes(width)) await screenshot(`owner-capacity-cards-${width}`);
          await evaluate(`document.querySelector('${card}').click()`); await ready(`${detail} .room-capacity-value`);
          assert(await evaluate(`document.querySelector('${detail} .room-capacity-value').textContent.includes('4 / 5')`),'Room details must match card availability');
          await check(`${role} capacity details ${width}x${height}`); checks++;
          if ([1440,390,320].includes(width)) await screenshot(`${role}-capacity-${width}`);
        }
        console.log(`PASS ${width}x${height}: owner, tenant and home capacity cards/details`);
        continue;
      }
      for (const role of bookingsOnly || inventoryViewsOnly || roomsOnly ? ['owner'] : headersOnly ? ['owner','tenant'] : usersOnly || adminOnly || propertiesOnly || overviewOnly ? ['admin'] : ['owner', 'tenant', 'admin']) {
        currentRole = role;
        await evaluate(`localStorage.setItem('bhms_token', 'layout-test'); localStorage.setItem('bhms_user', ${JSON.stringify(JSON.stringify({ ...owner, role }))});`);
        for (const tab of bookingsOnly ? ['bookings'] : inventoryViewsOnly ? ['properties','rooms'] : roomsOnly ? ['rooms'] : role === 'owner' ? ['overview', 'rooms', 'properties', 'bookings', 'visits', 'leases', 'payments', 'messages'] : role === 'tenant' ? ['overview', 'bookings', 'visits', 'leases', 'payments', 'messages'] : usersOnly ? ['users'] : propertiesOnly ? ['properties'] : overviewOnly ? ['overview'] : ['overview','users','properties']) {
          currentTab = tab;
          ownerRecordsMode = role === 'owner' && ['rooms', 'properties', 'leases', 'payments'].includes(tab) ? 'many' : 'normal';
          await send('Page.navigate', { url: `${origin}/dashboard?tab=${tab}${tab === 'messages' ? '&conversation=1' : ''}` });
          await ready(tab === 'messages' ? '.messenger' : '.main-content .content-card');
          await check(`${role} ${tab} ${width}x${height}`);
          checks++;
          if (bookingsOnly && width<=850) await screenshot(`bookings-mobile-${process.argv.includes('--baseline')?'before':'after'}-${width}`);
          if (inventoryViewsOnly) {
            const record = tab === 'rooms' ? '.owner-room-card' : '.property-row';
            const region = tab === 'rooms' ? '.owner-room-grid' : '.property-card-grid';
            assert(await evaluate(`(() => { const heading = document.querySelector('.owner-inventory-card > .card-heading'), add = heading.querySelector('.dashboard-add-button'), toggle = heading.querySelector('.owner-view-toggle'), h = heading.getBoundingClientRect(), a = add.getBoundingClientRect(), t = toggle.getBoundingClientRect(); return Math.abs(a.top-t.top) <= 3 && a.right <= h.right+1 && h.right-a.right <= 2 && a.width < h.width*.6 && h.height <= 55; })()`),'Add and view controls must share a compact top-right row, including on phones');
            for (const view of ['list','grid']) {
              await evaluate(`document.querySelector('.owner-view-toggle [aria-label="${view === 'list' ? 'List' : 'Grid'} view"]').click()`); await wait(100);
              const cardAppearance = () => evaluate(`(() => { const card = document.querySelector('${record}'), style = getComputedStyle(card), rect = card.getBoundingClientRect(); return { transform:style.transform,background:style.backgroundColor,top:rect.top,left:rect.left,width:rect.width,height:rect.height }; })()`);
              const beforeHover = await cardAppearance();
              const { root } = await send('DOM.getDocument');
              const { nodeId } = await send('DOM.querySelector',{ nodeId:root.nodeId,selector:record });
              await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
              const onHover = await cardAppearance();
              assert.notEqual(onHover.background,beforeHover.background,'Room and property cards must have a shaded hover background');
              assert.deepEqual({ ...onHover,background:beforeHover.background },beforeHover,'Hover shading must not move or resize cards in either view');
              await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:[] });
              for (const selector of [`${record} button.mini:not(.reject)`,`${record} button.reject`,'.owner-inventory-actions .dashboard-add-button',...(tab === 'properties' ? [`${record} .manage-rooms-button`] : [])]) {
                const appearance = () => evaluate(`(() => { const button = document.querySelector('${selector}'), style = getComputedStyle(button), rect = button.getBoundingClientRect(); return { background:style.backgroundColor,transform:style.transform,top:rect.top,left:rect.left,width:rect.width,height:rect.height }; })()`);
                const normal = await appearance();
                const button = await send('DOM.querySelector',{ nodeId:root.nodeId,selector });
                await send('CSS.forcePseudoState',{ nodeId:button.nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
                const hovered = await appearance();
                assert.notEqual(hovered.background,normal.background,'Edit, Delete, Add and Manage buttons must visibly shade on hover');
                assert.deepEqual({ ...hovered,background:normal.background },normal,'Hover must not move action buttons');
                await send('CSS.forcePseudoState',{ nodeId:button.nodeId,forcedPseudoClasses:[] });
              }
              assert(await evaluate(`document.querySelector('${region}').getAttribute('data-view') === '${view}' && document.querySelector('.owner-view-toggle [aria-pressed="true"]').getAttribute('aria-label') === '${view === 'list' ? 'List' : 'Grid'} view' && document.querySelectorAll('${record}').length === 60`),'Switching view must preserve every record and expose the active state');
              const overflowingCards = await evaluate(`[...document.querySelectorAll('${record}')].map((card,index) => ({ index,width:card.clientWidth,scrollWidth:card.scrollWidth,height:card.clientHeight,scrollHeight:card.scrollHeight })).filter(card => card.scrollWidth>card.width+1 || card.scrollHeight>card.height+1).slice(0,3)`);
              if (overflowingCards.length) await screenshot('inventory-card-overflow-debug');
              assert.deepEqual(overflowingCards,[],`All ${tab} ${view} contents must fit at ${width}x${height}`);
              if (tab === 'rooms') await checkRoomText(`${view} cards ${width}x${height}`);
              if (view === 'grid' && width <= 850) {
                assert(await evaluate(`(() => { const cards = [...document.querySelectorAll('${record}')].slice(0,3).map(card => card.getBoundingClientRect()); return Math.abs(cards[0].top-cards[1].top)<1 && cards[1].left >= cards[0].right && Math.abs(cards[0].width-cards[1].width)<1 && cards[2].top >= cards[0].bottom; })()`),'Mobile Grid mode must show exactly two equal-width rooms or properties per row');
                assert(await evaluate(`[...document.querySelectorAll('${record} button')].every(button => { const b=button.getBoundingClientRect(), card=button.closest('${record}').getBoundingClientRect(); return b.height >= 40 && b.left >= card.left && b.right <= card.right+1 && b.bottom <= card.bottom+1; })`),'Two-column mobile cards must retain usable buttons inside each card');
                if (tab === 'properties') assert(await evaluate(`(() => { const actions=document.querySelector('.property-card-actions'), edit=actions.querySelector('button:first-child').getBoundingClientRect(), remove=actions.querySelector('.reject').getBoundingClientRect(), manage=actions.querySelector('.manage-rooms-button').getBoundingClientRect(); return Math.abs(edit.top-remove.top)<1 && remove.left>=edit.right && manage.top>=edit.bottom && Math.abs(manage.left-edit.left)<1 && Math.abs(manage.right-remove.right)<1; })()`),'Mobile property cards must pair Edit/Delete above a full-width Manage rooms button');
              }
              const layout = await evaluate(`(() => { const records = document.querySelector('${region}'), main = document.querySelector('.main-content'); records.scrollTop=150; return { scroll:records.scrollHeight,height:records.clientHeight,scrollTop:records.scrollTop,mainScroll:main.scrollHeight,mainHeight:main.clientHeight }; })()`);
              assert(layout.scroll > layout.height && layout.scrollTop > 0 && layout.mainScroll <= layout.mainHeight+1,'Grid and list records must scroll internally');
              await evaluate(`document.querySelector('${region}').scrollTop=0`); await wait(50);
              if (view === 'list') assert(await evaluate(`(() => { const cards = [...document.querySelectorAll('${record}')].slice(0,3).map(card => card.getBoundingClientRect()); return cards.every(card => Math.abs(card.left-cards[0].left)<1 && Math.abs(card.width-cards[0].width)<1) && cards[1].top >= cards[0].bottom; })()`),'List mode must use full-width rows');
              await check(`owner ${tab} ${view} ${width}x${height}`); checks++;
              if ([1440,390,320].includes(width)) await screenshot(`owner-${tab}-${view}-view-${width}`);
              if (view === 'list') { await send('Page.reload'); await ready('.owner-inventory-card'); assert(await evaluate(`document.querySelector('${region}').getAttribute('data-view') === 'list'`),'Owner layout choice must survive reload'); }
            }
            await evaluate(`document.querySelector('${record}').click()`); await ready('.room-details-modal');
            if (tab === 'rooms') {
              assert(await evaluate(`document.querySelector('.owner-room-details').getAttribute('role') === 'dialog' && document.querySelector('.app-shell').inert && document.activeElement.matches('.owner-room-details > .modal-close') && document.querySelector('.room-detail-description').textContent.includes('Full room description ends here.')`),'Room details must preserve the full description, use a labelled dialog and take focus');
              if (width <= 850) {
                const roomLayout = await evaluate(`(() => { const modal=document.querySelector('.owner-room-details'), body=modal.querySelector('.room-detail-content'), gallery=modal.querySelector('.room-gallery'), footer=modal.querySelector('.room-detail-actions'); return { modalHeight:modal.clientHeight,modalScroll:modal.scrollHeight,bodyHeight:body.clientHeight,bodyScroll:body.scrollHeight,galleryHeight:gallery.getBoundingClientRect().height,footerBottom:footer.getBoundingClientRect().bottom,modalBottom:modal.getBoundingClientRect().bottom,stats:[...modal.querySelectorAll('.room-detail-stats > span')].map(el=>el.getBoundingClientRect().top),buttons:[...footer.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height) }; })()`);
                assert(roomLayout.modalScroll<=roomLayout.modalHeight+1 && roomLayout.bodyScroll>roomLayout.bodyHeight && roomLayout.galleryHeight<=192 && roomLayout.footerBottom<=roomLayout.modalBottom+1 && roomLayout.stats.every(top=>Math.abs(top-roomLayout.stats[0])<1) && roomLayout.buttons.every(height=>height>=44),'Mobile details must use a bounded gallery, three compact information tiles and fixed usable actions while only the body scrolls: '+JSON.stringify(roomLayout));
                const footerTop = await evaluate(`document.querySelector('.owner-room-details .room-detail-actions').getBoundingClientRect().top`);
                await evaluate(`document.querySelector('.owner-room-details .room-detail-content').scrollTop=300`); await wait(60);
                assert.equal(await evaluate(`document.querySelector('.owner-room-details .room-detail-actions').getBoundingClientRect().top`),footerTop,'Scrolling the room information must not move the action buttons');
                await evaluate(`document.querySelector('.owner-room-details .room-detail-content').scrollTop=0`); await wait(60);
              }
              await evaluate(`document.querySelector('.owner-room-details .room-gallery .next').click()`); await wait(60);
              assert(await evaluate(`document.querySelector('.owner-room-details .gallery-counter').textContent.includes('2 / 2')`),'Room photos must remain navigable');
              if ([1440,390,320].includes(width)) await screenshot(`compact-owner-room-details-${width}`);
              const { root } = await send('DOM.getDocument');
              for (const selector of ['.room-details-modal .room-edit','.room-details-modal .room-detail-actions .reject']) {
                const appearance = () => evaluate(`(() => { const button = document.querySelector('${selector}'), style = getComputedStyle(button), rect = button.getBoundingClientRect(); return { background:style.backgroundColor,top:rect.top,left:rect.left,transform:style.transform }; })()`);
                const normal = await appearance();
                const { nodeId } = await send('DOM.querySelector',{ nodeId:root.nodeId,selector });
                await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:['hover'] }); await wait(220);
                const hovered = await appearance(); assert.notEqual(hovered.background,normal.background,'Room detail Edit and Delete buttons must shade on hover'); assert.deepEqual({ ...hovered,background:normal.background },normal,'Room detail hover feedback must not move buttons');
                await send('CSS.forcePseudoState',{ nodeId,forcedPseudoClasses:[] });
              }
            }
            await evaluate(`document.querySelector('.room-details-modal .modal-close').click()`); await wait(70);
            if (tab === 'rooms' && width <= 850) {
              await evaluate(`document.querySelectorAll('.owner-room-card')[1].click()`); await ready('.owner-room-details');
              assert(await evaluate(`document.querySelector('.owner-room-details .room-gallery-empty').getBoundingClientRect().height<=66 && document.querySelector('#room-details-title').textContent.includes('North Wing Premium Room 102') && document.querySelector('.room-detail-property').textContent.includes('Longer Property Name') && !document.querySelector('.owner-room-details .gallery-arrow')`),'Rooms without photos must use a compact empty state and preserve long room/property names');
              await check(`compact room details without photos ${width}x${height}`); checks++;
              await evaluate(`document.querySelector('.owner-room-details > .modal-close').click()`); await wait(60);
            }
            if (tab === 'properties') {
              await evaluate(`document.querySelector('.property-card-actions .reject').click()`); await ready('.delete-property-confirmation');
              assert(await evaluate(`document.querySelector('.app-shell').inert && document.activeElement.classList.contains('delete-property-cancel') && document.querySelector('.delete-property-summary').textContent.includes('Estancia Cozy') && document.querySelector('#delete-property-description').textContent.includes('cannot be undone')`),'Property deletion must open a focused confirmation card with the correct property and warning');
              await check(`owner property deletion confirmation ${width}x${height}`); checks++;
              if ([1440,390,320].includes(width)) await screenshot(`owner-property-delete-confirmation-${width}`);
              await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
              assert(await evaluate(`!document.querySelector('.delete-property-confirmation') && !document.querySelector('.app-shell').inert && document.activeElement.matches('.property-card-actions .reject') && document.querySelectorAll('.property-row').length === 60`),'Escape must cancel deletion, restore focus and preserve every record');
            }
            await evaluate(`document.querySelector('.owner-inventory-actions .dashboard-add-button').click()`); await ready(tab === 'rooms' ? '.add-room-card' : '.property-creation-modal');
            await check(`owner ${tab} Add action ${width}x${height}`); checks++;
            continue;
          }
          if (roomsOnly) {
            const inventory = await evaluate(`(() => { const grid = document.querySelector('.owner-room-grid'), cards = [...grid.querySelectorAll('.owner-room-card')], main = document.querySelector('.main-content'); const rows = [...new Set(cards.map(card => Math.round(card.getBoundingClientRect().top)))]; return { rows:rows.slice(0,3),top:grid.getBoundingClientRect().top,bottom:grid.getBoundingClientRect().bottom,secondBottom:cards.filter(card => Math.round(card.getBoundingClientRect().top) === rows[1]).at(-1).getBoundingClientRect().bottom,mainHeight:main.clientHeight,mainScroll:main.scrollHeight,bodyFits:cards.every(card => card.scrollHeight <= card.clientHeight+1),gridHeight:grid.clientHeight,gridScroll:grid.scrollHeight,track:getComputedStyle(grid).gridAutoRows,wrapperHeight:grid.parentElement.clientHeight,wrapperType:getComputedStyle(grid.parentElement).containerType }; })()`);
            if (width > 850 && inventory.gridHeight >= 2*(inventory.rows[1]-inventory.rows[0])) assert(inventory.secondBottom <= inventory.bottom+1 && inventory.rows[2] >= inventory.bottom-8,`Two complete desktop room rows should fit where space permits: ${JSON.stringify(inventory)}`);
            assert(inventory.mainScroll <= inventory.mainHeight+1 && inventory.gridScroll > inventory.gridHeight,'Only the room inventory must scroll');
            if (!inventory.bodyFits) console.log('ROOM CARD OVERFLOW',await evaluate(`(() => { const card=document.querySelector('.owner-room-card'), body=card.querySelector('.owner-room-body'); return {card:{height:card.clientHeight,scroll:card.scrollHeight},body:{height:body.clientHeight,scroll:body.scrollHeight,minHeight:getComputedStyle(body).minHeight},children:[...card.children,...body.children].map(el=>({class:el.className,height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,min:getComputedStyle(el).minHeight,shrink:getComputedStyle(el).flexShrink}))}; })()`));
            assert(inventory.bodyFits,`Room card contents must not be clipped: ${JSON.stringify(inventory)}`);
            await checkRoomText(`room inventory ${width}x${height}`);
            if ([1920,1440,1024,390,320].includes(width)) await screenshot(`owner-two-room-rows-${width}`);
            await evaluate(`document.querySelector('.rooms-page .dashboard-add-button').click()`); await ready('.add-room-card');
            await evaluate(`(() => { const form = document.querySelector('.add-room-card form'); const set = (name,value,event) => { const input=form.elements.namedItem(name); input.value=value; input.dispatchEvent(new Event(event,{bubbles:true})); }; set('house','1','change'); set('roomNumber','101','input'); set('rate','1500','input'); set('capacity','2','input'); })()`); await wait(80);
            assert(await evaluate(`document.querySelector('.add-room-card [type="submit"]').disabled && document.querySelector('#room-number-hint').textContent.includes('already has')`),'Duplicate room number must be explained inline and prevent submission');
            await evaluate(`(() => { const input = document.querySelector('.add-room-card [name="roomNumber"]'); input.value='SERVER-DUPLICATE'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            await evaluate(`document.querySelector('.add-room-card [type="submit"]').click()`); await ready('.room-create-alert');
            assert(await evaluate(`document.querySelector('.room-create-alert').textContent.includes('Choose another number') && document.querySelector('.add-room-card [name="roomNumber"]').value === 'SERVER-DUPLICATE' && !document.querySelector('.main-content > .notice')`),'Server conflicts must preserve the form and show a friendly inline error instead of a SQL banner');
            await check(`room creation conflict ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`room-duplicate-validation-${width}`);
            continue;
          }
          if (role === 'owner' || role === 'tenant') {
            assert(await evaluate(`(() => { const header = document.querySelector('.member-dashboard-header'); const title = header?.querySelector('h1'); const buttons = [...header.querySelectorAll('.toolbar-buttons > button')]; const rect = header.getBoundingClientRect(); return document.querySelectorAll('.member-dashboard-header').length === 1 && !header.querySelector('.eyebrow') && title.classList.contains('member-page-title') && title.getBoundingClientRect().width <= 1 && rect.height <= 50 && buttons.length === 4 && buttons.every(button => { const b = button.getBoundingClientRect(); return b.width >= 40 && b.height >= 40 && b.top >= rect.top && b.bottom <= rect.bottom; }); })()`),'Every owner and tenant tab must keep a compact header, accessible hidden page title and visible shortcuts');
            if (headersOnly) {
              for (const panel of tab === 'overview' ? ['messages','notifications','apps','profile'] : ['messages','notifications']) {
                const label = panel === 'messages' ? 'Open messages' : panel === 'notifications' ? 'Open notifications,' : panel === 'apps' ? 'Open apps and shortcuts' : 'Open account menu';
                await evaluate(`document.querySelector('.member-dashboard-header [aria-label^="${label}"]').click()`); await ready('.toolbar-panel');
                await check(`${role} ${tab} ${panel} shortcut ${width}x${height}`); checks++;
                assert(await evaluate(`document.querySelector('.toolbar-panel').clientHeight >= 100`),'Shortcut panels must retain a useful scrollable height');
                await evaluate(`document.querySelector('.toolbar-backdrop').click()`); await wait(50);
              }
              if ([1440,390,320].includes(width) && (role === 'owner' && tab === 'properties' || role === 'tenant' && tab === 'visits')) await screenshot(`${role}-compact-header-${tab}-${width}`);
              if (width <= 850) {
                await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(70);
                assert(await evaluate(`document.querySelector('.sidebar-navigation').classList.contains('is-open') && document.querySelector('.main-content').inert`),'Compact headers must preserve the mobile navigation menu');
                await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(50);
              }
              continue;
            }
          }
          if (width <= 700) await checkMobileFilters(`${role} ${tab}`);
          if (role === 'admin') {
            assert(await evaluate(`!document.querySelector('.dashboard-page-header') && document.querySelector('.admin-page-title')?.textContent.trim().toLowerCase() === ${JSON.stringify(tab)}`),'Admin tabs must omit the large header while keeping an accessible page title');
            if (tab !== 'overview') {
              const compact = await evaluate(`(() => { const main = document.querySelector('.main-content'); const card = main.querySelector('.content-card'); const records = card.querySelector('.users-records,.property-card-grid,.table-wrap'); const mainRect = main.getBoundingClientRect(); const cardRect = card.getBoundingClientRect(); const padding = getComputedStyle(main); return { top:cardRect.top,expectedTop:mainRect.top+parseFloat(padding.paddingTop),bottom:cardRect.bottom,expectedBottom:mainRect.bottom-parseFloat(padding.paddingBottom),recordsHeight:records.clientHeight,mainHeight:main.clientHeight,mainScroll:main.scrollHeight }; })()`);
              assert(Math.abs(compact.top-compact.expectedTop) <= 2,`${tab} record card must start immediately after the compact main padding: ${JSON.stringify(compact)}`);
              assert(Math.abs(compact.bottom-compact.expectedBottom) <= 2,`${tab} record card must fill the available height: ${JSON.stringify(compact)}`);
              assert(compact.recordsHeight >= 75 && compact.mainScroll <= compact.mainHeight+1,`${tab} must prioritize an internally scrollable record area`);
              if ([1440,390,320].includes(width)) await screenshot(`admin-compact-${tab}-${width}`);
            }
          }
          if (role === 'admin' && tab === 'overview') {
            await ready('.overview-role-pie');
            const tenantCount = accounts.filter(account => account.role === 'tenant').length, ownerCount = accounts.filter(account => account.role === 'owner').length;
            assert(await evaluate(`document.querySelector('.overview-role-pie strong').textContent === '${tenantCount+ownerCount}' && document.querySelector('.overview-role-pie').getAttribute('aria-label').includes('Owners: ${ownerCount}')`),'The overview pie must use actual owners and tenants, excluding admins and guests');
            assert(await evaluate(`document.querySelectorAll('.overview-chart-card').length === 3 && document.querySelectorAll('.overview-growth-month').length === 6 && !document.querySelector('.overview-header button') && !document.querySelector('#overview-booking-status-title')`),'Admin overview must keep only the three requested charts, with no top-right refresh button');
            assert(await evaluate(`![...document.querySelectorAll('.sidebar nav .nav-item')].some(item => /^(Bookings|Payments)$/.test(item.textContent.trim()))`),'Admin navigation must omit booking and payment tabs');
            assert(await evaluate(`[...document.querySelectorAll('.overview-chart-card,.overview-metric,.overview-recent-card')].every(card => card.scrollWidth <= card.clientWidth+1)`),'Charts, metrics and recent records must fit their cards');
            if (width > 850 && height >= 560) {
              const fit = await evaluate(`(() => { const overview = document.querySelector('.admin-overview'); return { height:overview.clientHeight,scroll:overview.scrollHeight,footnote:document.querySelector('.overview-footnote').getBoundingClientRect().bottom,recent:[...document.querySelectorAll('.overview-recent-card')].map(card => ({bottom:card.getBoundingClientRect().bottom,listHeight:card.querySelector('.overview-recent-list').clientHeight})),charts:[...document.querySelectorAll('.overview-chart-card')].map(card => ({top:card.getBoundingClientRect().top,bottom:card.getBoundingClientRect().bottom,height:card.clientHeight,scroll:card.scrollHeight})) }; })()`);
              assert(fit.scroll <= fit.height+1 && fit.footnote <= height+1 && fit.charts.every(card => Math.abs(card.top-fit.charts[0].top) <= 1 && card.bottom <= height),`Desktop overview must fit entirely in the viewport with three charts in one row: ${JSON.stringify(fit)}`);
              assert(fit.charts.every(card => card.scroll <= card.height+1),`Collapsed charts must show all their contents without scrolling: ${JSON.stringify(fit)}`);
              assert(fit.recent.every(card => card.bottom <= height+1 && card.listHeight >= 40),`Recent record cards must remain on screen with useful scrollable lists: ${JSON.stringify(fit)}`);
            }
            if ([1440,390,320].includes(width) || height < 750 && width > 850) await screenshot(`admin-overview-${width}-${height}`);
            await evaluate(`document.querySelector('.overview-chart-data summary').scrollIntoView({block:'center'}); document.querySelector('.overview-chart-data summary').click()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.overview-chart-data tbody tr').length === 6 && document.querySelector('.overview-chart-data').open`),'Exact chart values must be accessible on phones as well as desktops');
            await check(`admin overview chart values ${width}x${height}`); checks++;
            await evaluate(`document.querySelector('.overview-chart-data summary').click()`); await wait(50);
            const visibleUser = await evaluate(`Boolean(document.querySelector('.overview-account-record'))`);
            if (visibleUser) {
              await evaluate(`document.querySelector('.overview-account-record').scrollIntoView({block:'center'}); document.querySelector('.overview-account-record').click()`); await ready('.account-review');
              await check(`admin overview account details ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.account-review').textContent.includes('Registered')`),'Recent registrations must open full account information');
              await evaluate(`document.querySelector('.account-details-close').click()`); await wait(100);
            }
            if (await evaluate(`Boolean(document.querySelector('.overview-property-record'))`)) {
              await evaluate(`document.querySelector('.overview-property-record').scrollIntoView({block:'center'}); document.querySelector('.overview-property-record').click()`); await ready('.admin-property-details');
              await check(`admin overview property details ${width}x${height}`); checks++;
              await evaluate(`document.querySelector('.admin-property-details-close').click()`); await wait(100);
            }
            await evaluate(`(() => { const select = document.querySelector('#overview-period'); select.value='7'; select.dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelector('.overview-recent-card header p').textContent.includes('last 7 days') && document.querySelector('.overview-role-pie strong').textContent === '${tenantCount+ownerCount}'`),'Activity window changes must not change all-time account composition');
            await evaluate(`document.querySelector('.overview-review-owners').click()`); await ready('.users-toolbar');
            assert(await evaluate(`document.querySelector('.user-filters select').value === 'owner' && document.querySelectorAll('.user-filters select')[1].value === 'pending'`),'Owner review shortcut must navigate to pending owners with the correct filters');
            await send('Page.navigate',{url:origin+'/dashboard'}); await ready('.overview-role-pie');
            overviewMode = 'error';
            await send('Page.reload'); await ready('.overview-error');
            assert(await evaluate(`!document.querySelector('.overview-role-pie') && document.querySelector('.overview-metric strong').textContent === '—' && document.querySelector('.overview-error').textContent.includes('not zero')`),'Failed requests must show unavailable data rather than false zero totals');
            await check(`admin overview partial API failure ${width}x${height}`); checks++;
            overviewMode = 'normal'; await evaluate(`document.querySelector('.overview-error button').click()`); await ready('.overview-role-pie');
            assert(await evaluate(`!document.querySelector('.overview-error')`),'Retry must recover chart data');
            overviewMode = 'empty'; await send('Page.reload'); await ready('.overview-role-pie');
            assert(await evaluate(`document.querySelector('.overview-metric strong').textContent === '0' && document.querySelector('.admin-overview').textContent.includes('No owner or tenant accounts yet.') && document.querySelector('.admin-overview').textContent.includes('No property listings yet.')`),'Successful empty API responses must have honest zero counts and empty-state messages');
            if (width > 850 && height >= 560) { const emptyFit = await evaluate(`[...document.querySelectorAll('.overview-chart-card')].map(card => ({name:card.querySelector('h3').textContent,height:card.clientHeight,scroll:card.scrollHeight}))`); if (emptyFit.some(card => card.scroll > card.height+1)) await screenshot('overview-empty-overflow'); assert(emptyFit.every(card => card.scroll <= card.height+1),'Empty charts must also fit their compact cards: '+JSON.stringify(emptyFit)); }
            await check(`admin overview empty state ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`admin-overview-empty-${width}`);
            overviewMode = 'normal'; await send('Page.reload'); await ready('.overview-role-pie');
            for (const removed of ['bookings','payments']) { await send('Page.navigate',{url:origin+'/dashboard?tab='+removed}); await ready('.admin-overview'); assert(await evaluate(`document.querySelector('.admin-page-title').textContent.trim() === 'Overview' && !document.querySelector('.owner-bookings-card,.payment-records-card')`),'Removed admin tab URLs must fall back to Overview'); }
            await send('Page.navigate',{url:origin+'/dashboard'}); await ready('.overview-role-pie');
          }
          if (role === 'admin' && tab === 'properties') {
            if (width <= 700) {
              assert(await evaluate(`document.querySelector('.admin-property-toolbar .filter-mobile-bar').getBoundingClientRect().height <= 55 && document.querySelector('.admin-property-toolbar .filter-search-button').getBoundingClientRect().width >= 40`),'Mobile property toolbar must remain compact with a usable search icon');
              await evaluate(`document.querySelector('.admin-property-toolbar .filter-search-button').click()`); await ready('.filter-panel[role="dialog"]');
              assert(await evaluate(`document.activeElement.id === 'admin-properties-search'`),'Property search icon must focus the search field');
            } else {
              assert(await evaluate(`(() => { const fields = [...document.querySelectorAll('.admin-property-filter-layout > *')].map(el => el.getBoundingClientRect()); return fields.every(field => Math.abs(field.bottom-fields[0].bottom) < 2); })()`),'Desktop property search and filters must share one compact row');
            }
            await evaluate(`(() => { const input = document.querySelector('#admin-properties-search'); input.value='BOARDING HOUSE 2'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 1 && document.querySelector('.admin-property-results').textContent.includes('1 of 18')`),'Property search must filter records case-insensitively');
            await evaluate(`document.querySelector('.admin-property-search-clear').click()`); await wait(50);
            await evaluate(`(() => { const status = document.querySelector('#admin-properties-status'); status.value='pending'; status.dispatchEvent(new Event('change',{bubbles:true})); const location = document.querySelector('#admin-properties-barangay'); location.value='estancia'; location.dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(80);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 6 && [...document.querySelectorAll('.admin-property-card .badge')].every(badge => badge.textContent === 'Pending review')`),'Status and barangay filters must combine');
            await evaluate(`(() => { const input = document.querySelector('#admin-properties-search'); input.value='no matching property'; input.dispatchEvent(new Event('input',{bubbles:true})); })()`); await wait(80);
            if (width <= 700) { await evaluate(`document.querySelector('.filter-show-results').click()`); await wait(80); }
            assert(await evaluate(`!document.querySelector('.admin-property-card') && document.querySelector('.admin-property-empty').textContent.includes('No properties match')`),'Unmatched property filters must show a resettable empty state');
            await check(`admin property filtered empty state ${width}x${height}`); checks++;
            await evaluate(`document.querySelector('.admin-property-empty button').click()`); await wait(80);
            assert.equal(propertyWrites.length,0,'Search and filtering must never write to the database');
            if ([1440,390,320].includes(width)) await screenshot(`admin-property-filters-${width}`);
            assert(await evaluate(`document.querySelectorAll('.admin-property-card').length === 18 && document.querySelector('.admin-properties-grid').scrollHeight > document.querySelector('.admin-properties-grid').clientHeight`),'All property records must be reachable through internal scrolling');
            assert(await evaluate(`document.querySelectorAll('.admin-property-card .admin-property-approve').length === 6 && document.querySelectorAll('.admin-property-card .admin-property-reject').length === 6`),'Only pending listings need review buttons');
            assert(await evaluate(`[...document.querySelectorAll('.admin-property-card')].every(card => card.scrollWidth <= card.clientWidth + 1)`),'Property cards must not overflow horizontally');
            await evaluate(`document.querySelector('.admin-property-card').focus()`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Enter',code:'Enter' }); await ready('.admin-property-details');
            await check(`admin property details ${width}x${height}`); checks++;
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-details-close') && document.querySelector('.app-shell').inert`),'Property details must take focus and make the background inert');
            assert(await evaluate(`(() => { const modal = document.querySelector('.admin-property-details'); const body = modal.querySelector('.admin-property-details-body'); const footer = modal.querySelector('.admin-property-details-footer'); const image = modal.querySelector('.admin-property-main-photo img'); return body.scrollHeight > body.clientHeight && modal.scrollHeight <= modal.clientHeight + 1 && footer.getBoundingClientRect().bottom <= modal.getBoundingClientRect().bottom + 1 && image.getBoundingClientRect().height <= 160 && modal.textContent.includes('alex.owner.with.a.long.email.address@example.com'); })()`),'Full details must retain the complete email, bounded photos and fixed footer while only the body scrolls');
            if ([1440,390,320].includes(width)) await screenshot(`admin-property-details-${width}`);
            await evaluate(`document.querySelector('.admin-property-photo-open').scrollIntoView({block:'center'}); document.querySelector('.admin-property-photo-open').click()`); await ready('.account-document-viewer');
            await check(`admin property full-size photo ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.admin-property-details').inert`),'Property details must become inert behind the full-size photo');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.account-document-viewer') && document.querySelector('.admin-property-details')`),'Escape should close only the photo preview');
            await evaluate(`document.querySelector('.admin-property-details-close').click()`); await wait(80);
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-card')`),'Closing details must restore the originating record focus');
            await evaluate(`document.querySelector('.admin-property-card .admin-property-approve').click()`); await ready('.admin-property-action-dialog');
            assert(await evaluate(`!document.querySelector('.admin-property-details') && document.querySelector('#admin-property-action-title').textContent.includes('Approve')`),'Approve must open its own confirmation, not property details');
            assert.equal(propertyWrites.length,0,'Opening a confirmation must never change a property');
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(80);
            await evaluate(`document.querySelector('.admin-property-card .admin-property-more').click()`); await ready('.admin-property-menu');
            await check(`admin property menu ${width}x${height}`); checks++;
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'ArrowDown',code:'ArrowDown' }); await wait(30);
            assert(await evaluate(`document.activeElement?.classList.contains('admin-property-delete')`),'Property actions must support keyboard navigation');
            await evaluate(`document.querySelector('.admin-property-delete').click()`); await ready('.admin-property-blocked');
            await check(`admin property blocked deletion ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('#admin-property-action-title').textContent.includes('Cannot Delete') && document.querySelector('.admin-property-linked-records').textContent.includes('Rooms: 2') && !document.querySelector('.admin-property-action-confirm') && document.querySelector('.admin-property-deactivate-instead')`),'Linked properties must show actual counts and a deactivation alternative, never a delete confirmation');
            assert.equal(propertyWrites.length,0,'Deletion preflight must stay read-only');
            if ([1440,390].includes(width)) await screenshot(`admin-property-delete-blocked-${width}`);
            await evaluate(`document.querySelector('.admin-property-deactivate-instead').click()`); await ready('.admin-property-action-confirm');
            assert(await evaluate(`document.querySelector('#admin-property-action-title').textContent.includes('Deactivate') && document.querySelector('.admin-property-action-dialog').textContent.includes('preserved')`),'Deactivation must be explained and separately confirmed');
            await evaluate(`document.querySelector('.admin-property-action-confirm').click()`); await wait(150);
            assert.deepEqual(propertyWrites,[{ id:1,method:'POST',body:{status:'suspended',expectedStatus:'pending',confirmChange:true} }]);
            assert(await evaluate(`document.querySelector('.admin-property-card .badge').textContent === 'Inactive' && document.querySelectorAll('.admin-property-card').length === 18`),'Deactivation must preserve the card and related records');
            await evaluate(`document.querySelector('.admin-property-card .admin-property-more').click()`); await ready('.admin-property-menu');
            assert(await evaluate(`document.querySelector('.admin-property-toggle-status').textContent.includes('Activate')`),'Inactive properties must be reactivatable');
            await evaluate(`document.querySelector('.admin-property-toggle-status').click()`); await ready('.admin-property-action-dialog');
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(80);
            await evaluate(`document.querySelectorAll('.admin-property-card')[1].querySelector('.admin-property-more').scrollIntoView({block:'nearest'})`); await wait(80);
            await evaluate(`document.querySelectorAll('.admin-property-card')[1].querySelector('.admin-property-more').click()`); await ready('.admin-property-menu');
            await evaluate(`document.querySelector('.admin-property-delete').click()`); await ready('.admin-property-delete-ack');
            await check(`admin unlinked-property deletion ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.admin-property-action-confirm').disabled && getComputedStyle(document.querySelector('.admin-property-action-confirm')).backgroundColor === 'rgb(232, 236, 234)'`),'Permanent delete must start disabled and gray');
            await evaluate(`document.querySelector('.admin-property-delete-ack input').click()`); await wait(250);
            const deleteButton = await evaluate(`(() => { const button = document.querySelector('.admin-property-action-confirm'); return { disabled:button.disabled,color:getComputedStyle(button).backgroundColor }; })()`);
            assert(!deleteButton.disabled && deleteButton.color === 'rgb(183, 53, 63)',`Only explicit acknowledgment should enable the red delete button: ${JSON.stringify(deleteButton)}`);
            await evaluate(`document.querySelector('.admin-property-action-cancel').click()`); await wait(100);
            assert.equal(propertyWrites.length,1,'Canceling permanent deletion must not send a DELETE');
          }
          if (role === 'admin' && tab === 'users') {
            if ([844,1440,390,320].includes(width)) await screenshot(`admin-users-initial-${width}`);
            const shape = await evaluate(`(() => { const records = document.querySelector('.users-records'); const main = document.querySelector('.main-content'); const search = document.querySelector('#users-search').getBoundingClientRect(); return { height:records.clientHeight,mainHeight:main.clientHeight,mainScroll:main.scrollHeight,mobile:document.querySelector('.users-mobile-list').getClientRects().length > 0,search:{ width:search.width,top:search.top,bottom:search.bottom }, sections:[...document.querySelector('.users-records-card').children].map(el => ({ name:el.className,height:el.getBoundingClientRect().height })) }; })()`);
            assert(shape.height >= 75, `Users need a useful record area at ${width}x${height}: ${JSON.stringify(shape)}`);
            assert(shape.mainScroll <= shape.mainHeight + 1, 'Users must scroll records rather than the dashboard page');
            assert.equal(shape.mobile,width <= 850,'Users must switch from table to cards on narrow screens');
            if (width <= 700) {
              assert.equal(shape.search.width,0,'Mobile user search must be collapsed until the search icon is pressed');
              assert(await evaluate(`(() => { const icon = document.querySelector('.users-toolbar .filter-search-button'); const toolbar = document.querySelector('.users-toolbar'); return icon.getBoundingClientRect().width >= 40 && toolbar.getBoundingClientRect().height <= 70 && document.querySelector('.users-records-card > .card-heading').getBoundingClientRect().height <= 30; })()`),'Mobile Users must have a compact, accessible search icon and a small card title');
            } else assert(shape.search.width > 100 && shape.search.top >= 0 && shape.search.bottom <= height,'Desktop user search must remain visible');
            const openUserSearch = async () => {
              if (width > 700) return;
              await evaluate(`document.querySelector('.users-toolbar .filter-search-button').click()`); await ready('.users-toolbar .filter-panel[role="dialog"]');
              assert(await evaluate(`document.activeElement?.id === 'users-search'`),'The search icon must focus the user search field');
              await check(`admin on-demand search ${width}x${height}`);
            };
            const closeUserSearch = async () => {
              if (width > 700) return;
              await evaluate(`document.querySelector('.users-toolbar .filter-show-results').click()`); await wait(80);
              assert(await evaluate(`document.querySelector('#users-search').getBoundingClientRect().width === 0`),'The search field must collapse after showing results');
            };
            const typeSearch = async value => { await openUserSearch(); await evaluate(`(() => { const input = document.querySelector('#users-search'); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input',{ bubbles:true })); })()`); await wait(100); await closeUserSearch(); };
            assert(await evaluate(`!document.querySelector('.users-show-all')`),'The Show all accounts button must not be present');
            assert(await evaluate(`!document.querySelector('.user-pagination,.users-view-details')`),'Users must not show pagination or View details buttons');
            assert.equal(await evaluate(`document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length`),accounts.length,'Every filtered user must be rendered in the scrollable record card');
            assert(await evaluate(`(() => { const rows = [...document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}')]; const pending = ${JSON.stringify(accounts.map(account => account.role === 'owner' && account.owner_verification_status === 'pending'))}; return rows.every((row,index) => Boolean(row.querySelector('.users-review-toggle')) === pending[index] && Boolean(row.querySelector('.users-more-toggle'))); })()`),'Review must appear only for pending owners; approved/rejected accounts must retain their triple-dot actions');
            const accountCheckboxes = width <= 850 ? '.users-mobile-card input[type="checkbox"]' : '.users-desktop-table tbody input[type="checkbox"]';
            assert.equal(await evaluate(`document.querySelectorAll('${accountCheckboxes}').length`),accounts.length,'Every account, regardless of role, must have a checkbox');
            assert(await evaluate(`document.querySelector('${accountCheckboxes}').disabled`),'The signed-in account must be protected from selection');
            const initialRecords = await evaluate(`(() => { const records = document.querySelector('.users-records'); return { height:records.clientHeight,scroll:records.scrollHeight,toolbarTop:document.querySelector('.users-toolbar').getBoundingClientRect().top }; })()`);
            assert(initialRecords.scroll > initialRecords.height,'Long user lists must have their own scrollbar');
            await evaluate(`document.querySelector('.users-records').scrollTop = 300`); await wait(80);
            const scrolledRecords = await evaluate(`(() => { const records = document.querySelector('.users-records'); const header = document.querySelector(innerWidth <= 850 ? '.users-mobile-selection' : '.users-desktop-table th'); return { scroll:records.scrollTop,toolbarTop:document.querySelector('.users-toolbar').getBoundingClientRect().top,top:records.getBoundingClientRect().top,headerTop:header.getBoundingClientRect().top }; })()`);
            assert(scrolledRecords.scroll > 0 && scrolledRecords.toolbarTop === initialRecords.toolbarTop,'Only the user records should scroll, not the search/filter toolbar');
            assert(Math.abs(scrolledRecords.top-scrolledRecords.headerTop) <= 2,'Record selection or column headers must stay visible while scrolling');
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(50);
            await typeSearch('  MARIA  ');
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('1 of ${accounts.length}')`),'Searching a name must narrow the entire record list');
            await check(`admin name search ${width}x${height}`); checks++;
            await typeSearch('  SANTOS@EXAMPLE.COM  ');
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('1 of ${accounts.length}')`),'User search must match emails case-insensitively');
            await typeSearch('no-such-user');
            assert(await evaluate(`document.querySelector('.users-records').textContent.includes('No users match your search or filters.') && document.querySelector('.users-results-summary').textContent.includes('0 of ${accounts.length}')`),'Unmatched search must display a clear empty state');
            await check(`admin empty search ${width}x${height}`); checks++;
            await openUserSearch(); await evaluate(`document.querySelector('.users-search-clear').click()`); await wait(80); await closeUserSearch();
            assert(await evaluate(`document.querySelector('.users-results-summary').textContent.includes('${accounts.length} of ${accounts.length}')`),'Clear search must restore all accounts');
            if (width <= 850) await evaluate(`document.querySelector('.users-mobile-identity').click()`);
            else await evaluate(`(() => { const row = document.querySelector('.users-desktop-table tbody tr'); row.focus(); row.dispatchEvent(new KeyboardEvent('keydown',{ key:'Enter',bubbles:true })); })()`);
            await ready('.account-review');
            await check(`admin user details ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.account-review').textContent.includes('maria.santos@example.com')`),'User details must remain accessible');
            assert(await evaluate(`document.querySelector('.account-review').getAttribute('role') === 'dialog' && document.querySelector('.app-shell').hasAttribute('inert') && document.activeElement.classList.contains('account-details-close') && document.querySelector('.account-documents-not-required') && !document.querySelector('.account-review .review-actions')`),'Tenant details must be an accessible read-only dialog with no owner-review actions');
            await evaluate(`document.querySelector('.account-details-close').click()`); await wait(80);
            const openOwnerDetails = async index => {
              const selector = width <= 850 ? '.users-mobile-identity' : '.users-desktop-table tbody tr';
              await evaluate(`document.querySelectorAll('${selector}')[${index}].scrollIntoView({ block:'nearest' })`); await wait(80);
              await evaluate(`document.querySelectorAll('${selector}')[${index}].click()`); await ready('.account-review');
            };
            await openOwnerDetails(1);
            await check(`admin full owner details ${width}x${height}`); checks++;
            assert(await evaluate(`(() => { const card = document.querySelector('.account-review'); const body = card.querySelector('.account-details-body'); const images = [...card.querySelectorAll('.account-document-image img')]; const rect = body.getBoundingClientRect(); const footer = card.querySelector('.account-details-footer').getBoundingClientRect(); return card.textContent.includes('alex.owner.with.a.long.email.address@example.com') && card.textContent.includes('09171234567') && card.querySelectorAll('.account-document-tile').length === 6 && images.every(image => image.getBoundingClientRect().height <= 125 && getComputedStyle(image).objectFit === 'contain') && body.clientHeight >= 75 && body.scrollHeight > body.clientHeight && rect.bottom <= footer.top+1 && card.querySelectorAll('.review-actions button').length === 2; })()`),'Owner details must show full contact data, bounded images, deduplicated uploads, and pending-only review actions');
            const detailsPositions = await evaluate(`(() => { const card = document.querySelector('.account-review'); return { header:card.querySelector('.account-details-header').getBoundingClientRect().top,footer:card.querySelector('.account-details-footer').getBoundingClientRect().top }; })()`);
            await evaluate(`document.querySelector('.account-details-body').scrollTop = 450`); await wait(100);
            assert(await evaluate(`(() => { const card = document.querySelector('.account-review'); return card.querySelector('.account-details-body').scrollTop > 0 && card.querySelector('.account-details-header').getBoundingClientRect().top === ${detailsPositions.header} && card.querySelector('.account-details-footer').getBoundingClientRect().top === ${detailsPositions.footer}; })()`),'Scrolling account content must keep the header, close button, and decision buttons in place');
            if ([1440,390,320].includes(width)) await screenshot(`admin-account-details-${width}`);
            await evaluate(`document.querySelector('.account-document-open').scrollIntoView({ block:'nearest' }); document.querySelector('.account-document-open').click()`); await ready('.account-document-viewer');
            await check(`admin document preview ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.account-review').hasAttribute('inert') && document.querySelector('#account-document-title').textContent === 'Government-issued ID' && document.activeElement.classList.contains('document-close') && !document.querySelector('.account-document-stage [role="alert"]')`),'Opening a document must show a named full-size preview and keep focus within the viewer');
            if ([1440,390].includes(width)) await screenshot(`admin-account-document-preview-${width}`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(100);
            assert(await evaluate(`!document.querySelector('.account-document-viewer') && document.querySelector('.account-review') && document.activeElement.classList.contains('account-document-open')`),'Escape must close only the document preview and restore focus to its thumbnail');
            await evaluate(`document.querySelector('.account-review .primary').click()`); await ready('.owner-review-confirmation');
            assert(await evaluate(`!document.querySelector('.account-review') && document.querySelector('.owner-review-confirm').textContent.includes('Confirm approval')`),'Approving from full details must still require confirmation');
            await evaluate(`document.querySelector('.owner-review-cancel').click()`); await wait(100);
            await openOwnerDetails(4);
            assert(await evaluate(`!document.querySelector('.account-review .review-actions') && document.querySelector('.account-details-badges').textContent.includes('Approved')`),'Approved owner details must not offer another review');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(100);
            await openOwnerDetails(7);
            assert(await evaluate(`document.querySelectorAll('.account-document-empty').length === 2 && document.querySelector('.account-review').textContent.includes('No government ID uploaded.') && !document.querySelector('.account-review .review-actions')`),'Missing uploads must have compact placeholders and rejected owners must remain read-only');
            await evaluate(`document.querySelector('.account-details-close-footer').click()`); await wait(100);
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            const selection = width <= 850 ? '.users-mobile-selection input' : '.users-desktop-table thead input';
            await evaluate(`document.querySelector('${selection}').click()`); await ready('.users-bulk-review');
            assert(await evaluate(`document.querySelector('.users-bulk-review').textContent.includes('(${accounts.filter(account => account.role === 'owner' && account.owner_verification_status === 'pending').length})')`),'Bulk review must include only pending owners within the mixed-status selection');
            assert(await evaluate(`document.querySelector('.users-delete-selected').textContent.includes('(${accounts.length-1})')`),'Bulk deletion must include all matching accounts except the signed-in admin');
            await evaluate(`document.querySelector('.users-bulk-review').click()`); await ready('.user-action-menu');
            await check(`admin owner review menu ${width}x${height}`); checks++;
            if ([1440,390].includes(width)) await screenshot(`admin-owner-review-menu-${width}`);
            await evaluate(`document.querySelector('.user-menu-approve').click()`); await ready('.owner-review-confirmation');
            await check(`admin bulk owner confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.owner-review-accounts').children.length === ${accounts.filter(account => account.role === 'owner' && account.owner_verification_status === 'pending').length} && document.querySelector('.owner-review-confirmation').textContent.includes('Account activation and existing records will not be changed.')`),'Bulk approval must explain its exact pending accounts and limited scope');
            if ([1440,390].includes(width)) await screenshot(`admin-owner-review-confirmation-${width}`);
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.owner-review-confirmation')`),'Escape must cancel the owner review without changing accounts');
            const reviewButton = width <= 850 ? '.users-mobile-actions .users-review-toggle' : '.users-desktop-table .users-review-toggle';
            await evaluate(`document.querySelector('${reviewButton}').scrollIntoView({ block:'nearest' })`); await wait(100);
            await evaluate(`document.querySelector('${reviewButton}').click()`); await ready('.user-action-menu');
            const menuDom = await send('DOM.getDocument');
            const rejectNode = await send('DOM.querySelector',{ nodeId:menuDom.root.nodeId,selector:'.user-menu-reject' });
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:['hover'] }); await wait(250);
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-menu-reject')).backgroundColor === 'rgb(180, 64, 64)' && getComputedStyle(document.querySelector('.user-menu-reject')).color === 'rgb(255, 255, 255)'`),'Reject must show a red background with white text on hover');
            if ([1440,390].includes(width)) await screenshot(`admin-reject-hover-${width}`);
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:['hover','active'] }); await wait(100);
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-menu-reject')).backgroundColor === 'rgb(146, 38, 50)'`),'Reject must stay red while pressed');
            await send('CSS.forcePseudoState',{ nodeId:rejectNode.nodeId,forcedPseudoClasses:[] });
            await evaluate(`document.querySelector('.user-menu-reject').click()`); await ready('.owner-review-confirmation');
            await check(`admin single owner rejection ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.owner-review-accounts').children.length === 1 && document.querySelector('.owner-review-confirm').textContent.includes('Confirm rejection')`),'Row review must target exactly that owner');
            assert(await evaluate(`getComputedStyle(document.querySelector('.owner-review-confirm.reject')).backgroundColor === 'rgb(180, 64, 64)'`),'The rejection confirmation must have a red action button');
            await evaluate(`document.querySelector('.owner-review-cancel').click()`); await wait(80);
            await evaluate(`document.querySelector('.users-delete-selected').click()`); await ready('.user-delete-confirmation');
            await check(`admin bulk deletion confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-delete-confirmation .owner-review-accounts').children.length === ${accounts.length-1} && document.querySelector('.user-delete-confirm').disabled && document.querySelector('.user-delete-confirmation').textContent.includes('none will be deleted')`),'Bulk deletion must list every target, explain dependency protection, and require acknowledgment');
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-delete-confirm')).backgroundColor === 'rgb(227, 231, 232)'`),'Permanent deletion must be gray before acknowledgment');
            await evaluate(`document.querySelector('.user-delete-acknowledgment input').click()`); await wait(80);
            assert(await evaluate(`!document.querySelector('.user-delete-confirm').disabled && document.querySelector('.app-shell').hasAttribute('inert')`),'Acknowledgment enables confirmation while background controls are inert');
            await wait(250); // Allow the gray-to-red button transition to finish.
            assert(await evaluate(`getComputedStyle(document.querySelector('.user-delete-confirm')).backgroundColor === 'rgb(173, 50, 60)'`),'Permanent deletion must have a distinct red destructive-action style');
            if ([1440,390].includes(width)) await screenshot(`admin-user-delete-confirmation-${width}`);
            await evaluate(`document.querySelector('.user-delete-cancel').click()`); await wait(80);
            await evaluate(`document.querySelector('${selection}').click(); document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            const moreButton = width <= 850 ? '.users-mobile-actions .users-more-toggle' : '.users-desktop-table .users-more-toggle';
            await evaluate(`document.querySelectorAll('${moreButton}')[1].scrollIntoView({ block:'nearest' })`); await wait(100);
            await evaluate(`document.querySelectorAll('${moreButton}')[1].click()`); await ready('.user-menu-delete');
            await check(`admin account actions menu ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-action-menu').textContent.includes('Deactivate account') && document.querySelector('.user-menu-delete').textContent.includes('Delete account')`),'The triple-dot menu must contain activation and deletion actions');
            await evaluate(`document.querySelector('.user-menu-delete').click()`); await ready('.user-delete-confirmation');
            await check(`admin single deletion confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.user-delete-confirmation .owner-review-accounts').children.length === 1 && document.querySelector('.user-delete-confirmation').textContent.includes('alex.owner.with.a.long.email.address@example.com') && document.querySelector('.user-delete-confirm').disabled`),'Single deletion must show the exact target and reset acknowledgment');
            await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
            assert(await evaluate(`!document.querySelector('.user-delete-confirmation') && document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length === ${accounts.length}`),'Canceling deletion must leave all accounts intact');
            userDeletionBlockedMode = true;
            await evaluate(`document.querySelectorAll('${moreButton}')[1].scrollIntoView({ block:'nearest' })`); await wait(100);
            await evaluate(`document.querySelectorAll('${moreButton}')[1].click()`); await ready('.user-menu-delete');
            await evaluate(`document.querySelector('.user-menu-delete').click()`); await ready('.user-manage-blocked');
            await check(`admin blocked Manage Account ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('#user-delete-title').textContent === 'Manage Account' && document.querySelector('.user-delete-warning').textContent.includes('Action Blocked') && document.querySelector('.user-manage-summary').textContent.includes('alex.owner.with.a.long.email.address@example.com') && document.querySelector('.user-manage-links').textContent.includes('3 linked records') && document.querySelector('.user-manage-links').textContent.includes('12 linked records') && document.querySelector('.user-manage-links').textContent.includes('4 linked records')`),'Delete in the triple-dot menu must immediately show the blocked account and actual dependency counts');
            assert(await evaluate(`!document.querySelector('.user-delete-confirm,.user-delete-acknowledgment') && document.querySelector('.user-deactivate-confirm').textContent.includes('Proceed with Deactivation')`),'A blocked account must offer deactivation instead of permanent deletion');
            assert.equal(userAccountWrites.length,0,'Opening the Manage Account card must not modify an account');
            if ([1440,390,320].includes(width)) await screenshot(`admin-manage-account-blocked-${width}`);
            await evaluate(`document.querySelector('.user-deactivate-confirm').click()`); await ready('.user-deactivation-success');
            await check(`admin deactivation result ${width}x${height}`); checks++;
            assert.deepEqual(userAccountWrites,[{ id:2,body:{ isActive:false } }],'The fallback must deactivate only the displayed account, without changing its role or deleting it');
            assert(await evaluate(`document.querySelector('.user-deactivation-success').textContent.includes('preserved') && document.querySelector('.user-deactivate-confirm').disabled && document.querySelector('.user-deactivate-confirm').textContent.includes('already inactive')`),'Deactivation must confirm success and prevent repeated toggling');
            await evaluate(`document.querySelector('.user-delete-cancel').click()`); await wait(80); userDeletionBlockedMode = false;
            assert.equal(await evaluate(`document.querySelectorAll('${width <= 850 ? '.users-mobile-card' : '.users-desktop-table tbody tr'}').length`),accounts.length,'Deactivation must preserve the account record');
            await evaluate(`document.querySelector('.users-records').scrollTop = 0`); await wait(80);
            if ([1440,390,320].includes(width)) await screenshot(`admin-users-${width}`);
            if ([1440,390,320].includes(width)) {
              assert(await evaluate(`!document.querySelector('.users-nav-badge')`),'Existing accounts and account-status actions must not create new-registration notifications');
              extraMockUsers = [{ ...accounts[0],id:32,full_name:'New Tenant',email:'new.tenant@example.com' },{ ...accounts[1],id:33,full_name:'New Owner',email:'new.owner@example.com' }];
              await wait(5200); await ready('.users-nav-badge');
              if (width <= 850) { await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`); await wait(100); }
              await check(`admin new-user badge ${width}x${height}`); checks++;
              assert(await evaluate(`(() => { const badge = document.querySelector('.users-nav-badge'); const rect = badge.getBoundingClientRect(); const button = badge.closest('button').getBoundingClientRect(); return badge.textContent.trim() === '2' && badge.getAttribute('aria-label') === '2 new users' && rect.width >= 22 && rect.left > button.left+button.width/2 && button.right-rect.right <= 24 && rect.right <= button.right; })()`),'Each new registration must increment an accessible badge aligned to the right of Users');
              await screenshot(`admin-new-users-badge-${width}`);
              await evaluate(`document.querySelector('.users-nav-badge').closest('button').click()`); await wait(150);
              assert(await evaluate(`!document.querySelector('.users-nav-badge')`),'Opening Users must mark registrations as seen and clear the badge');
              extraMockUsers = [];
            }
          }
          if (tab === 'visits' && role === 'owner') {
            const initial = await evaluate(`(() => {
              const table = document.querySelector('.visit-requests-table');
              const main = document.querySelector('.main-content');
              return { height: table.clientHeight, scrollHeight: table.scrollHeight, mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight,
                headerTop: document.querySelector('.dashboard-page-header').getBoundingClientRect().top, controlsTop: document.querySelector('.visit-record-controls').getBoundingClientRect().top };
            })()`);
            assert(initial.height >= 75 && initial.scrollHeight > initial.height, `Visit records must have their own useful scroll area at ${width}x${height}: ${JSON.stringify(initial)}`);
            assert(initial.mainScrollHeight <= initial.mainHeight + 1, 'Visit records must not scroll the main page');
            await evaluate(`document.querySelector('.visit-requests-table').scrollTop = 180`);
            await wait(50);
            const scrolled = await evaluate(`(() => {
              const table = document.querySelector('.visit-requests-table');
              return { top: table.getBoundingClientRect().top, scrollTop: table.scrollTop, headTop: (innerWidth <= 700 ? table.querySelector('.visit-mobile-selection') : table.querySelector('th')).getBoundingClientRect().top,
                headerTop: document.querySelector('.dashboard-page-header').getBoundingClientRect().top, controlsTop: document.querySelector('.visit-record-controls').getBoundingClientRect().top };
            })()`);
            assert(scrolled.scrollTop > 0, 'Visit records did not scroll');
            assert(Math.abs(scrolled.top - scrolled.headTop) <= 2, 'Visit column headers must remain visible while scrolling');
            assert(scrolled.headerTop === initial.headerTop && scrolled.controlsTop === initial.controlsTop, 'Scrolling records moved the page controls');
            if (width <= 700) {
              assert(await evaluate(`document.querySelector('.visit-requests-table').scrollWidth <= document.querySelector('.visit-requests-table').clientWidth + 1`), 'Mobile visits must not require horizontal scrolling');
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
              await evaluate(`(() => { const field = document.querySelector('.visit-filter-bar select:nth-of-type(1)'); const status = document.querySelectorAll('.visit-filter-bar select')[1]; status.value = 'pending'; status.dispatchEvent(new Event('change', { bubbles: true })); })()`);
              await wait(100);
              assert.equal(await evaluate(`document.querySelectorAll('.visit-mobile-card').length`), 4, 'Visit status filter must update mobile cards');
              await evaluate(`document.querySelector('.filter-reset').click(); document.querySelector('.filter-show-results').click()`);
              await wait(100);
              assert.equal(await evaluate(`document.querySelectorAll('.visit-mobile-card').length`), 12, 'Reset must restore visit cards');
            }
            if ([1440, 390].includes(width)) await screenshot(`visit-records-scroll-${width}`);
            await evaluate(`document.querySelector('.visit-requests-table').scrollTop = 0; (innerWidth <= 700 ? document.querySelector('.visit-mobile-selection input') : document.querySelector('.visit-requests-table thead input')).click()`);
            await wait(100);
            await check(`selected visit bulk controls ${width}`);
            const actions = await evaluate(`(() => { const approve = document.querySelector('.visit-bulk-actions .visit-bulk-approve:not(.visit-bulk-delete)'); const remove = document.querySelector('.visit-bulk-delete'); return { enabled: !remove.disabled, approveLeft: approve.getBoundingClientRect().left, deleteLeft: remove.getBoundingClientRect().left, approveTop: approve.getBoundingClientRect().top, deleteTop: remove.getBoundingClientRect().top }; })()`);
            assert(actions.enabled && actions.deleteLeft > actions.approveLeft && Math.abs(actions.approveTop - actions.deleteTop) <= 1, `Delete Selected must sit beside Approve Selected at ${width}`);
            if (width === 390) await screenshot('mobile-visit-bulk-actions');
            await evaluate(`document.querySelector('.visit-bulk-delete').click()`);
            await ready('.delete-visit-confirmation');
            await check(`visit deletion confirmation ${width}`);
            assert(await evaluate(`document.querySelector('#delete-visit-title').textContent.includes('12 visit requests')`), 'Confirmation must reflect the selected request count');
            await evaluate(`document.querySelector('.delete-visit-confirmation .modal-actions button').click(); (innerWidth <= 700 ? document.querySelector('.visit-mobile-selection input') : document.querySelector('.visit-requests-table thead input')).click()`);
            await wait(100);
          }
          if (tab === 'visits' && role === 'tenant') {
            await ready('.tenant-visits-card');
            if (width > 700) {
              const filters = await evaluate(`(() => { const toolbar = document.querySelector('.tenant-visits-card .visit-record-controls').getBoundingClientRect(); const fields = [...document.querySelectorAll('.tenant-visits-card .visit-filter-bar input, .tenant-visits-card .visit-filter-bar select')].map(field => { const rect = field.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, height: rect.height, type: field.type }; }); return { left: toolbar.left, right: toolbar.right, fields }; })()`);
              assert.equal(filters.fields[0].type, 'search', 'Tenant visit desktop filters must start with Search');
              assert(Math.abs(filters.fields[0].left - filters.left) <= 1 && Math.abs(filters.fields[2].right - filters.right) <= 1, `Tenant desktop filters must use the full row at ${width}`);
              assert(filters.fields.every(field => Math.abs(field.top - filters.fields[0].top) <= 1 && Math.abs(field.height - filters.fields[0].height) <= 1), 'Tenant filter fields must have matching alignment and height');
            }
            assert(await evaluate(`document.querySelector('.dashboard-page-header h1').textContent.includes('My visit requests')`), 'Tenant page must be titled My visit requests');
            assert(!(await evaluate(`Boolean(document.querySelector('.visit-bulk-actions'))`)), 'Tenants must not have owner bulk actions');
            assert(await evaluate(`(() => { const main = document.querySelector('.main-content'); const records = document.querySelector('.tenant-visits-table'); return records.clientHeight >= 75 && main.scrollHeight <= main.clientHeight + 1; })()`), `Tenant visits must keep records inside the dashboard at ${width}x${height}`);
            if ([1440, 390].includes(width)) await screenshot(`tenant-visits-${width}`);
            await evaluate(`(innerWidth <= 700 ? document.querySelector('.tenant-visit-mobile-list .tenant-visit-view') : document.querySelector('.tenant-visits-table table .tenant-visit-view')).click()`);
            await ready('.visit-details-modal');
            await check(`tenant visit details ${width}`);
            assert(await evaluate(`(() => { const details = document.querySelector('.visit-details-modal'); return details.textContent.includes('I would like to view this room.') && details.textContent.includes('owner@example.com') && !details.textContent.includes('Approve visit') && !details.textContent.includes('Decline visit'); })()`), 'Tenant visit details must be complete and read-only');
            await evaluate(`document.querySelector('.visit-details-modal .modal-close').click()`);
            await wait(100);
          }
          if (tab === 'messages') {
            await ready('.send-message');
            const chat = await evaluate(`({ paneHeight: document.querySelector('.message-scroll').clientHeight, composerBottom: document.querySelector('.message-composer').getBoundingClientRect().bottom })`);
            assert(chat.paneHeight >= 40 && chat.composerBottom <= height + 1, `Chat must keep messages and composer visible at ${width}x${height}`);
            if (role === 'owner' && width === 390) await screenshot('mobile-messages');
          }
          if (role === 'owner' && tab === 'rooms' && [1920, 390].includes(width)) await screenshot(`owner-rooms-${width}`);
          if (role === 'owner' && tab === 'properties') {
            await evaluate(`document.querySelector('.property-card-actions .mini:not(.reject)').click()`);
            await ready('.property-edit-card');
            await check(`property editor ${width}x${height}`);
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 1, 'Property editor must show the saved photo');
            await evaluate(`document.querySelector('.property-photo-remove').click()`);
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 0, 'Removing a property photo must update the draft');
            await evaluate(`(() => { const picker = document.querySelector('.property-photo-add input'); const transfer = new DataTransfer(); const bytes = Uint8Array.from(atob(${JSON.stringify(property.permit_images[0].split(',')[1])}), char => char.charCodeAt(0)); transfer.items.add(new File([bytes], 'new-photo.png', { type: 'image/png' })); picker.files = transfer.files; picker.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            await ready('.property-edit-photo-grid img');
            assert.equal(await evaluate(`document.querySelectorAll('.property-edit-photo-grid img').length`), 1, 'Adding a property photo must show its preview');
            if ([1440, 390].includes(width)) await screenshot(`edit-property-${width}`);
            await evaluate(`document.querySelector('.property-editor-footer button[type="submit"]').click()`);
            await ready('.property-edit-card .save-confirmation-card');
            await check(`property editor confirmation ${width}x${height}`);
            assert(await evaluate(`(() => { const card = document.querySelector('.property-edit-card').getBoundingClientRect(); const footer = document.querySelector('.property-editor-footer').getBoundingClientRect(); const button = document.querySelector('.property-edit-card .save-confirmation-card button').getBoundingClientRect(); return button.top >= card.top && button.bottom <= footer.top; })()`), 'Property save confirmation must be brought into view above the sticky footer');
            await evaluate(`document.querySelector('.property-edit-card .save-confirmation-card .mini').click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
            await wait(100);
            assert(!(await evaluate(`Boolean(document.querySelector('.property-edit-card'))`)), 'Escape should dismiss the unsaved property editor');
            assert.equal(await evaluate(`document.querySelectorAll('.property-row img').length`), 60, 'Cancelling photo edits must keep the saved gallery');
          }
          if (role === 'owner' && tab === 'properties' && width === 390) {
            await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);
            await ready('.sidebar-navigation.is-open');
            const menu = await evaluate(`({ height: document.querySelector('.sidebar-navigation').getBoundingClientRect().height, visible: document.querySelector('.sidebar-navigation').getBoundingClientRect().bottom <= innerHeight })`);
            assert(menu.visible, 'Mobile navigation leaves viewport');
            await screenshot('mobile-navigation');
            await evaluate(`document.querySelector('.mobile-navigation-toggle').click(); document.querySelector('.dashboard-add-button').click()`);
            await ready('.property-creation-modal');
            await check('mobile add property');
            await screenshot('mobile-add-property');
            checks++;
          }
          if (tab === 'bookings' && role === 'owner') {
            if (bookingsOnly && width>850 && !process.argv.includes('--baseline')) {
              const fit = await evaluate(`(() => { const table=document.querySelector('.owner-bookings-table'), card=document.querySelector('.owner-bookings-card'), labels=[...document.querySelectorAll('.booking-filter-label')], bar=document.querySelector('.booking-filter-bar'); return {width:table.clientWidth,scroll:table.scrollWidth,headingHeight:card.querySelector('.card-heading').getBoundingClientRect().height,filterHeight:bar.getBoundingClientRect().height,labels:labels.every(label=>getComputedStyle(label).position==='static'&&label.getBoundingClientRect().height>8)}; })()`);
              assert(fit.scroll<=fit.width+1 && fit.headingHeight<=55 && fit.filterHeight<=90 && fit.labels,'Desktop bookings need compact labelled filters and no horizontal table scrolling: '+JSON.stringify(fit));
              await evaluate(`document.querySelector('.owner-bookings-table .booking-menu-toggle').click()`); await ready('.desktop-booking-menu');
              const menuFit=()=>evaluate(`(() => { const menu=document.querySelector('.desktop-booking-menu'), rect=menu.getBoundingClientRect(), buttons=[...menu.querySelectorAll('button')].map(button=>button.getBoundingClientRect());return rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight&&buttons[0].bottom<=buttons[1].top&&buttons.every(button=>button.left>=rect.left&&button.right<=rect.right+1); })()`);
              assert(await menuFit(),'Desktop menu actions must stack inside a viewport-bounded popup');
              if ([1920,1440,1024].includes(width)) await screenshot(`desktop-bookings-menu-${width}`);
              await evaluate(`document.querySelector('.desktop-booking-menu .booking-view-action').click()`); await ready('.booking-details-modal');
              await evaluate(`document.querySelector('.booking-details-modal .modal-close').click(); document.querySelector('.owner-bookings-table').scrollTop=10000`); await wait(100);
              await evaluate(`document.querySelectorAll('.owner-bookings-table .booking-menu-toggle')[document.querySelectorAll('.owner-bookings-table .booking-menu-toggle').length-1].click()`); await ready('.desktop-booking-menu');
              assert(await menuFit(),'The last record menu must open upwards rather than clip below the viewport');
              await evaluate(`document.querySelector('.owner-bookings-table').scrollTop=0`); await wait(80);
              assert(await evaluate(`!document.querySelector('.desktop-booking-menu')`),'Scrolling must dismiss the anchored desktop menu');
              await check(`desktop bookings ${width}x${height}`); checks++;
              if ([1920,1440,1024].includes(width)) await screenshot(`desktop-bookings-${width}`);
            }
            const bookingArea = await evaluate(`(() => {
              const main = document.querySelector('.main-content');
              const card = document.querySelector('.owner-bookings-card').getBoundingClientRect();
              const records = document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table');
              return { cardBottom: card.bottom, contentBottom: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom), mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight, recordsHeight: records.clientHeight, recordsScrollHeight: records.scrollHeight };
            })()`);
            assert(Math.abs(bookingArea.cardBottom - bookingArea.contentBottom) <= 2, `Booking card must fill the remaining height at ${width}x${height}`);
            assert(bookingArea.mainScrollHeight <= bookingArea.mainHeight + 1, 'Booking records must not scroll the dashboard page');
            assert(bookingArea.recordsHeight >= 75 && bookingArea.recordsScrollHeight > bookingArea.recordsHeight, `Bookings must have a useful internal scroll area at ${width}x${height}: ${JSON.stringify(bookingArea)}`);
            await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop = 120`);
            await wait(50);
            assert(await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop > 0`), 'Booking records must scroll internally');
            await evaluate(`document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table').scrollTop = 0`);
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
            }
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input').length`), 0, 'Calendar fields must be hidden until Custom Range is chosen');
            await evaluate(`(() => { const field = document.querySelector('select[aria-describedby="booking-date-help"]'); field.value = 'custom'; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            await ready('.booking-custom-range');
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input[type="date"]').length`), 2, 'Custom Range must reveal both calendar date inputs');
            await check(`booking custom date filters ${width}x${height}`);
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-reset').click(); document.querySelector('.filter-show-results').click()`);
            } else {
              await evaluate(`(() => { const field = document.querySelector('select[aria-describedby="booking-date-help"]'); field.value = 'upcoming'; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
            }
            await wait(100);
            assert.equal(await evaluate(`document.querySelectorAll('.booking-custom-range input').length`), 0, 'Choosing a preset must hide custom calendars');
            if (width === 1440) await screenshot('owner-bookings-1440');
            const mobile = await evaluate(`document.querySelector('.owner-booking-mobile-list').getBoundingClientRect().height > 0`);
            assert.equal(mobile, width <= 850, 'Owner booking cards must replace the table only in narrow views');
            if (width <= 850) {
              assert.equal(await evaluate(`document.querySelector('.owner-bookings-table').getBoundingClientRect().height`), 0, 'Owner table should be hidden in card view');
              assert(await evaluate(`(() => { const header = document.querySelector('.booking-mobile-header'); const card = document.querySelector('.booking-mobile-card'); return header.clientHeight <= 66 && card.scrollWidth <= card.clientWidth + 1; })()`), 'Booking cards must have a compact header without horizontal overflow');
              assert.equal(await evaluate(`getComputedStyle(document.querySelector('.booking-mobile-status[data-status="pending"]')).color`), 'rgb(255, 255, 255)', 'Pending status must use the reference blue badge with white text');
              await evaluate(`document.querySelector('.booking-mobile-card .booking-menu-toggle').click()`);
              await ready('.booking-mobile-menu');
              await check(`owner booking action menu ${width}`);
              assert(await evaluate(`Boolean(document.querySelector('.booking-mobile-menu .booking-confirm-action'))`), 'Pending card must expose confirmation in its menu');
              await evaluate(`document.querySelector('.booking-mobile-menu .booking-view-action').click()`);
              await ready('.booking-details-modal');
              await check(`owner booking details ${width}`);
              await evaluate(`document.querySelector('.booking-details-modal .modal-close').click()`);
              await wait(100);
              await evaluate(`document.querySelector('.booking-mobile-card .booking-menu-toggle').click()`);
              await ready('.booking-mobile-menu');
              await evaluate(`document.querySelector('.booking-mobile-menu .booking-delete-action').click()`);
              await ready('.delete-booking-confirmation');
              await check(`owner booking delete confirmation ${width}`);
              await evaluate(`document.querySelector('.delete-booking-confirmation .modal-actions button').click()`);
              await wait(100);
              if (width === 390) await screenshot('mobile-bookings');
            }
            // A filter with no matches must not collapse the card or record area.
            if (width <= 700) {
              await evaluate(`document.querySelector('.filter-summary').click()`);
              await ready('.filter-panel[role="dialog"]');
            }
            await evaluate(`(() => { const field = document.querySelector('.booking-filter-bar input[type="search"]'); field.value = 'no-such-booking-layout-test'; field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            if (width <= 700) await evaluate(`document.querySelector('.filter-show-results').click()`);
            await wait(100);
            const emptyBookingArea = await evaluate(`(() => { const card = document.querySelector('.owner-bookings-card').getBoundingClientRect(); const records = document.querySelector(innerWidth <= 850 ? '.owner-booking-mobile-list' : '.owner-bookings-table'); return { bottom: card.bottom, height: records.clientHeight, text: records.textContent }; })()`);
            assert(emptyBookingArea.text.includes('No bookings match these filters.'), 'Bookings must show the empty state');
            assert(Math.abs(emptyBookingArea.bottom - bookingArea.cardBottom) <= 2 && Math.abs(emptyBookingArea.height - bookingArea.recordsHeight) <= 2, 'Empty bookings must retain the full available card and records height');
            if ([1440, 390].includes(width)) await screenshot(`empty-owner-bookings-${width}`);
          }
          if (tab === 'bookings' && role !== 'owner' && width <= 390) {
            const scrollable = await evaluate(`(() => { const table = document.querySelector('.main-content .table-wrap'); return table.classList.contains('table-overflows') && table.tabIndex === 0 && table.getAttribute('role') === 'region'; })()`);
            assert(scrollable, 'Small-screen records need a scroll hint and keyboard access');
          }
          if (role === 'owner' && tab === 'leases') {
            await evaluate(`(() => { const row = [...document.querySelectorAll('.lease-record')].find(record => record.getClientRects().length); row.focus(); row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
            await ready('.lease-details-modal');
            await check(`lease details ${width}x${height}`); checks++;
            const detailText = await evaluate(`document.querySelector('.lease-details-modal').textContent`);
            for (const text of ['Maria Santos', 'maria.santos@example.com', '09171234567', 'Open ended', 'No smoking.', 'Please provide a desk.', 'Estancia', 'Security deposit', 'Received', 'Pending']) assert(detailText.includes(text), `Lease details must include ${text}`);
            assert.equal(await evaluate(`document.activeElement.classList.contains('lease-details-close')`), true, 'Lease modal must receive keyboard focus');
            if ([1440, 390].includes(width)) await screenshot(`lease-details-${width}`);
            await evaluate(`document.querySelector('.lease-end-trigger').click()`);
            await ready('.lease-end-confirmation');
            await check(`lease end confirmation ${width}x${height}`); checks++;
            assert(await evaluate(`(() => { const button = document.querySelector('.lease-end-cancel'); const r = button.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), 'End lease cancellation must remain reachable');
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
            await wait(100);
            assert(await evaluate(`Boolean(document.querySelector('.lease-details-modal')) && !document.querySelector('.lease-end-confirmation')`), 'Escape must cancel ending without closing lease details');
            await evaluate(`document.querySelector('.lease-payments-trigger').click()`);
            await ready('.lease-payment-context');
            await check(`lease linked payments ${width}x${height}`); checks++;
            assert.equal(await evaluate(`document.querySelectorAll('.payment-records-table tbody tr').length`), 1, 'Lease payments must match exactly one booking');
            await evaluate(`document.querySelector('.lease-payment-context button').click()`);
            await wait(100);
            assert.equal(await evaluate(`document.querySelectorAll('.payment-records-table tbody tr').length`), 12, 'Show all payments must clear lease scope');
            await send('Page.navigate', { url: `${origin}/dashboard?tab=leases` });
            await ready('.owner-leases-table .lease-record');
          }
          if (tab === 'payments' && ['owner', 'tenant'].includes(role)) {
            if (role === 'owner') {
              await evaluate(`document.querySelector('.gcash-merchant-trigger').click()`);
              await ready('.merchant-secret-key');
              await check(`owner merchant configuration ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.merchant-secret-key').type === 'password' && document.querySelector('.merchant-webhook code').textContent.includes('/paymongo/1')`), 'Owner setup must use private fields and the correct webhook URL');
              await evaluate(`(() => { const key = document.querySelector('.merchant-secret-key'); key.value = 'sk_test_layoutOwnerKey'; key.dispatchEvent(new Event('input',{ bubbles:true })); const password = document.querySelector('.merchant-password'); password.value = 'Layout test only'; password.dispatchEvent(new Event('input',{ bubbles:true })); document.querySelector('.merchant-ownership input').click(); document.querySelector('.merchant-connect-trigger').click(); })()`);
              await ready('.merchant-connect-final');
              await check(`owner merchant connection confirmation ${width}x${height}`); checks++;
              if ([1440,390].includes(width)) await screenshot(`owner-merchant-connect-${width}`);
              await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
              await evaluate(`document.querySelector('.merchant-disconnect-trigger').click()`);
              await ready('.merchant-connect-final');
              await check(`owner merchant disconnect confirmation ${width}x${height}`); checks++;
              await send('Input.dispatchKeyEvent',{ type:'keyDown',key:'Escape',code:'Escape' }); await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
              await evaluate(`document.querySelector('.gcash-settings-trigger').click()`);
              await ready('.payment-flow-modal .payment-form select');
              await check(`owner GCash settings ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('Set up GCash payments')`));
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            } else {
              await evaluate(`document.querySelector('.pay-room-fee').click()`);
              await ready('.gcash-payee');
              await check(`tenant GCash payment ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.gcash-number').textContent.includes('09171234567')`), 'GCash must show the configured receiving account');
              await evaluate(`(() => {
                const reference = document.querySelector('.payment-form input[type="text"]'); reference.value = '1234567890123'; reference.dispatchEvent(new Event('input', { bubbles: true }));
                const input = document.querySelector('.receipt-picker input[type="file"]'); const transfer = new DataTransfer();
                const bytes = Uint8Array.from(atob(${JSON.stringify(property.permit_images[0].split(',')[1])}), char => char.charCodeAt(0));
                transfer.items.add(new File([bytes], 'gcash-receipt.png', { type: 'image/png' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
              })()`);
              await ready('.receipt-preview img');
              if ([1440, 390].includes(width)) await screenshot(`tenant-gcash-payment-${width}`);
              await evaluate(`document.querySelector('.payment-review-submit').click()`);
              await ready('.transfer-confirmed');
              await check(`tenant GCash confirmation ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-submit-final').disabled`), 'A GCash submission must require confirming the transfer happened');
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              assert(await evaluate(`Boolean(document.querySelector('.gcash-payee')) && !document.querySelector('.transfer-confirmed')`), 'Escape must cancel only the submission confirmation');
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            }
            const table = role === 'owner' ? '.payment-records-table' : '.tenant-payment-records';
            await evaluate(`document.querySelector('${table} tbody tr button').click()`);
            await ready('.payment-receipt img');
            await check(`${role} payment details ${width}x${height}`); checks++;
            assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('1234567890123')`), 'Payment details must show the full GCash reference');
            if (role === 'owner') {
              await evaluate(`document.querySelector('.payment-verify-trigger').click()`);
              await ready('.payment-review-final');
              await check(`owner payment verification ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-review-final').disabled`), 'Owner confirmation requires acknowledgment of actual receipt');
              await evaluate(`document.querySelector('.owner-receipt-consent input').click()`);
              assert(await evaluate(`!document.querySelector('.payment-review-final').disabled`), 'Owner receipt acknowledgment enables confirming payment');
              if ([1440,390].includes(width)) await screenshot(`owner-payment-confirmation-${width}`);
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
            } else assert(await evaluate(`!document.querySelector('.payment-verify-trigger')`), 'Tenants must not be able to verify their own transfers');
            if ([1440, 390].includes(width)) await screenshot(`${role}-gcash-details-${width}`);
            await evaluate(`document.querySelector('.payment-modal-close').click()`);
            if (role === 'tenant') {
              gatewayMode = true;
              await evaluate(`document.querySelector('.pay-room-fee').click()`);
              await ready('.payment-checkout-trigger');
              await check(`tenant automatic GCash checkout ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-flow-modal').textContent.includes('TEST MODE') && !document.querySelector('.receipt-picker')`), 'Online checkout must show test mode and not require a receipt');
              if ([1440,390].includes(width)) await screenshot(`tenant-online-gcash-${width}`);
              await evaluate(`document.querySelector('.payment-checkout-trigger').click()`);
              await ready('.payment-checkout-final');
              await check(`tenant automatic GCash confirmation ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-confirmation').textContent.includes('merchant account')`), 'Checkout confirmation must explain the recipient');
              assert(await evaluate(`document.querySelector('.payment-checkout-final').disabled`), 'Checkout requires explicit monthly approval');
              if ([1440,390].includes(width)) await screenshot(`tenant-online-gcash-confirmation-${width}`);
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
              gatewayMode = false;
              await ready('.rent-approve-button');
              await check(`tenant rent reminder ${width}x${height}`); checks++;
              if ([1440,390].includes(width)) await screenshot(`tenant-rent-reminder-${width}`);
              await evaluate(`document.querySelector('.rent-approve-button').click()`);
              await ready('.payment-checkout-trigger');
              await check(`tenant reminder payment selection ${width}x${height}`); checks++;
              assert.equal(await evaluate(`document.querySelector('.payment-form select').value`), '99', 'Reminder must select its exact room instead of the default room');
              assert.equal(await evaluate(`document.querySelector('.payment-form input[type="month"]').value`), rentReminder.rent_month, 'Reminder must select its exact billing month');
              await evaluate(`document.querySelector('.payment-checkout-trigger').click()`);
              await ready('.monthly-payment-consent');
              await check(`tenant monthly approval ${width}x${height}`); checks++;
              assert(await evaluate(`document.querySelector('.payment-checkout-final').disabled`), 'Fresh approval must be required for every monthly payment');
              await evaluate(`document.querySelector('.monthly-payment-consent input').click()`);
              assert(await evaluate(`!document.querySelector('.payment-checkout-final').disabled`), 'Tenant consent should enable continuing to GCash');
              if ([1440,390].includes(width)) await screenshot(`tenant-monthly-approval-${width}`);
              // Do not click checkout: this harness must never create a payment or charge.
              await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
              await wait(80);
              await evaluate(`document.querySelector('.payment-modal-close').click()`);
            }
          }
          if (role === 'owner' && ['properties', 'rooms', 'payments', 'leases'].includes(tab)) {
            const recordSelector = { properties: '.property-card-grid', rooms: '.owner-room-grid', payments: '.payment-records-table', leases: '.owner-leases-table' }[tab];
            const measureRecords = () => evaluate(`(() => {
              const main = document.querySelector('.main-content');
              const card = main.querySelector('.content-card').getBoundingClientRect();
              const records = main.querySelector('${recordSelector}');
              return { bottom: card.bottom, contentBottom: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom), height: records.clientHeight, scrollHeight: records.scrollHeight, mainHeight: main.clientHeight, mainScrollHeight: main.scrollHeight };
            })()`);
            const full = await measureRecords();
            assert(Math.abs(full.bottom - full.contentBottom) <= 2, `${tab} card must fill the remaining height at ${width}x${height}`);
            assert(full.mainScrollHeight <= full.mainHeight + 1, `${tab} must not scroll the dashboard page`);
            assert(full.height >= 75 && full.scrollHeight > full.height, `${tab} needs a useful internal record scroll area at ${width}x${height}: ${JSON.stringify(full)}`);
            await evaluate(`document.querySelector('${recordSelector}').scrollTop = 160`);
            await wait(50);
            assert(await evaluate(`document.querySelector('${recordSelector}').scrollTop > 0`), `${tab} records must scroll internally`);
            if (width === 1440) await screenshot(`full-owner-${tab}-${width}`);
            ownerRecordsMode = 'empty';
            await send('Page.navigate', { url: `${origin}/dashboard?tab=${tab}` });
            await ready(`${recordSelector} ${tab === 'rooms' ? '.owner-room-empty' : '.empty'}`);
            await check(`empty owner ${tab} ${width}x${height}`);
            checks++;
            const empty = await measureRecords();
            assert(Math.abs(empty.bottom - full.bottom) <= 2 && Math.abs(empty.height - full.height) <= 2, `${tab} empty state must retain the full card and records height`);
            assert(empty.mainScrollHeight <= empty.mainHeight + 1, `${tab} empty state must not scroll the dashboard page`);
            if ([1440, 390].includes(width)) await screenshot(`empty-owner-${tab}-${width}`);
            ownerRecordsMode = 'normal';
          }
        }
      }
      if (bookingsOnly || inventoryViewsOnly || roomsOnly || headersOnly || usersOnly || adminOnly || propertiesOnly || overviewOnly) { console.log(`PASS ${width}x${height}: ${bookingsOnly ? 'owner Bookings' : inventoryViewsOnly ? 'owner inventory Grid/List views' : roomsOnly ? 'room inventory and creation' : headersOnly ? 'owner and tenant headers' : usersOnly ? 'admin Users' : propertiesOnly ? 'admin Properties' : overviewOnly ? 'admin Overview' : 'all admin tabs'}`); continue; }
      await evaluate(`localStorage.setItem('bhms_user', ${JSON.stringify(JSON.stringify({ ...owner, role: 'tenant' }))});`);
      await send('Page.navigate', { url: origin + '/browse' });
      await ready('.tenant-browse .room-card');
      await check(`tenant browse ${width}`);
      if (width <= 700) await checkMobileFilters('tenant browse');
      await evaluate(`document.querySelector('.tenant-browse .book').click()`);
      await ready('.booking-request-card');
      await check(`booking form ${width}x${height}`);
      if (width === 390) await screenshot('mobile-book-room');
      checks += 2;
      for (const route of ['/', '/auth/login', '/auth/signup']) {
        await send('Page.navigate', { url: origin + route });
        await ready(route === '/' ? '.home-room-card' : '.login-card');
        await check(`${route} ${width}x${height}`);
        if (route === '/' && width <= 700) await checkMobileFilters('home rooms');
        checks++;
      }
      console.log(`PASS ${width}x${height}: desktop/mobile tabs, public pages, booking dialog`);
    }
    assert.deepEqual(errors, [], 'Browser runtime errors');
    console.log(`PASS ${checks} layout checks. Screenshots: ${artifacts}`);
  } finally {
    socket?.close();
    browser.kill();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

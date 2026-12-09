const assert = require('node:assert/strict');

let property;
let writes;
let permitRequests;

function response(endpoint, request) {
  if (['/api/boarding-houses/mine', '/api/boarding-houses/manage'].includes(endpoint)) {
    return [property];
  }
  if (endpoint === '/api/boarding-houses/manage/1/status' && request.method === 'POST') {
    writes.push(JSON.parse(request.postData));
    property = { ...property, status: 'approved' };
    return property;
  }
  if (endpoint.startsWith('/api/boarding-houses/1/permit')) permitRequests++;
}

async function run({ send, evaluate, ready, check, origin, width, height, property: fixture, setRole }) {
  property = {
    ...fixture, id: 1, owner_id: 1, status: 'pending',
    permit_workflow_enabled: true, permit_verified_year: null, permit_images: [],
  };
  writes = [];
  permitRequests = 0;

  async function enter(role, selector) {
    setRole(role, 'properties');
    const account = { id: 1, role, full_name: 'Property test account', email: role + '@example.test' };
    await evaluate('localStorage.setItem("bhms_token","layout-test");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify(account))+');');
    await send('Page.navigate', { url: origin + '/dashboard?tab=properties' });
    await ready(selector);
  }

  await enter('owner', '.owner-property-card');
  assert(await evaluate('document.querySelector(".owner-property-card").textContent.includes("Add rooms after an admin approves this property.")'));
  assert(await evaluate('!document.querySelector(".manage-rooms-button, .manage-rooms-menu-item, .owner-property-permit")'));
  await check('Owner pending property ' + width);

  await enter('admin', '.admin-property-approve');
  await evaluate('document.querySelector(".admin-property-approve").click()');
  await ready('app-action-confirmation .action-confirm');
  await check('Admin property approval ' + width);
  await evaluate('document.querySelector("app-action-confirmation .action-confirm").click()');
  await ready('.admin-property-card[data-status="approved"]');
  assert.deepEqual(writes, [{ status: 'approved', expectedStatus: 'pending', confirmChange: true }]);

  await enter('owner', '.manage-rooms-button');
  assert(await evaluate('document.querySelector(".manage-rooms-button").textContent.includes("Manage rooms")'));
  assert.equal(permitRequests, 0);
  await check('Owner approved property ' + width);
  console.log('PASS permit-free property approval at ' + width + 'x' + height);
  return 3;
}

module.exports = { response, run };

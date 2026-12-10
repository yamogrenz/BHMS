const assert = require('node:assert/strict');
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhV8AAAAASUVORK5CYII=';
const rejectionReason = 'Add a clearer photo of the main entrance.';

let property;
let writes;
let permitRequests;

function response(endpoint, request) {
  if (['/api/boarding-houses/mine', '/api/boarding-houses/manage'].includes(endpoint)) {
    return [property];
  }
  if (endpoint === '/api/boarding-houses/manage/1/status' && request.method === 'POST') {
    const body = JSON.parse(request.postData);
    writes.push(body);
    property = { ...property, status: body.status, rejection_reason: body.rejectionReason ?? null, review_revision: property.review_revision + 1 };
    return property;
  }
  if (endpoint === '/api/boarding-houses/1' && request.method === 'PUT') {
    const body = JSON.parse(request.postData);
    assert.equal(body.resubmitForReview, true);
    assert.equal(body.expectedReviewRevision, 1);
    property = { ...property, name: body.name, status: 'pending', rejection_reason: null, review_revision: 2 };
    return property;
  }
  if (endpoint.startsWith('/api/boarding-houses/1/permit')) permitRequests++;
}

async function run({ send, evaluate, ready, check, origin, width, height, property: fixture, setRole }) {
  property = {
    ...fixture, id: 1, owner_id: 1, status: 'pending', review_revision: 0, property_images: [photo],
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

  await enter('admin', '.admin-property-reject');
  await evaluate('document.querySelector(".admin-property-reject").click()');
  await ready('app-action-confirmation textarea');
  assert.equal(await evaluate('document.querySelector("app-action-confirmation .action-confirm").disabled'), true);
  await evaluate(`(() => { const reason = document.querySelector('app-action-confirmation textarea'); reason.value = ${JSON.stringify(rejectionReason)}; reason.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await ready('app-action-confirmation .action-confirm:not(:disabled)');
  await check('Admin property rejection ' + width);
  await evaluate('document.querySelector("app-action-confirmation .action-confirm").click()');
  await ready('.admin-property-card[data-status="rejected"]');

  await enter('owner', '.owner-property-card');
  await evaluate('document.querySelector(".owner-property-primary").click()');
  await ready('.owner-property-details');
  assert((await evaluate('document.querySelector(".owner-property-details").textContent')).includes(rejectionReason));
  await evaluate(`Array.from(document.querySelectorAll('.owner-property-actions button')).find(button => button.textContent.includes('Edit and resubmit')).click()`);
  await ready('.property-edit-form');
  await check('Owner property correction ' + width);
  await evaluate(`(() => { const name = document.querySelector('[name=editPropertyName]'); name.value = 'Corrected test property'; name.dispatchEvent(new Event('input', {bubbles:true})); document.querySelector('.property-edit-form button[type=submit]').click(); })()`);
  await ready('app-editor-confirmation .editor-confirm-action');
  await evaluate('document.querySelector("app-editor-confirmation .editor-confirm-action").click()');
  await ready('.owner-property-approval[data-status="pending"]');
  assert.equal(property.name, 'Corrected test property');

  await enter('admin', '.admin-property-approve');
  await evaluate('document.querySelector(".admin-property-approve").click()');
  await ready('app-action-confirmation .action-confirm');
  await check('Admin property approval ' + width);
  await evaluate('document.querySelector("app-action-confirmation .action-confirm").click()');
  await ready('.admin-property-card[data-status="approved"]');
  assert.deepEqual(writes, [
    { status: 'rejected', expectedStatus: 'pending', expectedReviewRevision: 0, confirmChange: true, rejectionReason },
    { status: 'approved', expectedStatus: 'pending', expectedReviewRevision: 2, confirmChange: true },
  ]);

  await enter('owner', '.manage-rooms-button');
  assert(await evaluate('document.querySelector(".manage-rooms-button").textContent.includes("Manage rooms")'));
  assert.equal(permitRequests, 0);
  await check('Owner approved property ' + width);
  console.log('PASS permit-free property approval at ' + width + 'x' + height);
  return 5;
}

module.exports = { response, run };

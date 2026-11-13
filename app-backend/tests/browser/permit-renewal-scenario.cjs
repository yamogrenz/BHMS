const assert = require('node:assert/strict');
const year = new Date().getFullYear(),
  png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQn1QtPqmaAUIBAB5uBJEL43hQAAAAAElFTkSuQmCC';
let row,
  submissions = [],
  role = 'owner',
  writes = [];
function response(endpoint, request) {
  if (['/api/boarding-houses/mine', '/api/boarding-houses/manage'].includes(endpoint))
    return [{ ...row, permit_renewal_pending: submissions.some((s) => s.status === 'pending') }];
  if (endpoint === '/api/boarding-houses/1/permit')
    return {
      property_id: 1,
      property_name: row.name,
      property_status: row.status,
      revision: row.permit_revision || 0,
      status: row.permit_status,
      renewal_status: submissions.some((s) => s.status === 'pending') ? 'under_review' : null,
      expires_on: row.permit_verified_year ? row.permit_verified_year + '-12-31' : null,
      days_remaining: row.permit_status === 'expired' ? -1 : 40,
      can_accept_new_requests: row.permit_status === 'valid',
      can_review: role === 'admin',
      permit_details: row.permit_details,
      permit_images: [png],
      submissions,
      history: [],
    };
  if (endpoint === '/api/boarding-houses/1/permit/submissions' && request.method === 'POST') {
    const body = JSON.parse(request.postData);
    assert.equal(body.permitDetails.expiryDate, year + '-12-31');
    assert.equal(body.permitImages.length, 1);
    assert(body.clientRequestId);
    writes.push(body);
    const s = {
      id: 1,
      status: 'pending',
      permit_year: year,
      permit_details: body.permitDetails,
      permit_images: [png],
      review_note: '',
      created_at: new Date().toISOString(),
    };
    submissions = [s];
    return s;
  }
  if (
    endpoint === '/api/boarding-houses/1/permit/submissions/1/review' &&
    request.method === 'POST'
  ) {
    const body = JSON.parse(request.postData);
    assert.equal(role, 'admin');
    assert.equal(body.documentsChecked, true);
    assert.equal(body.confirmReview, true);
    assert.equal(body.expectedRevision, 0);
    writes.push(body);
    submissions[0].status = 'approved';
    row = {
      ...row,
      permit_status: 'valid',
      permit_details: submissions[0].permit_details,
      permit_verified_year: year,
      permit_revision: 1,
    };
    return submissions[0];
  }
}
async function run({
  send,
  evaluate,
  ready,
  check,
  screenshot,
  origin,
  width,
  height,
  property,
  setRole,
}) {
  writes = [];
  submissions = [];
  let checks = 0;
  row = {
    ...property,
    id: 1,
    name: 'Kalibo test property',
    owner_id: 1,
    status: 'approved',
    permit_workflow_enabled: true,
    permit_status: 'needs_verification',
    permit_verified_year: null,
    permit_revision: 0,
    permit_details: {
      issuedDate: year - 1 + '-01-01',
      expiryDate: year - 1 + '-12-31',
      permitYear: year - 1,
      permitNumber: 'OLD',
      plateNumber: 'PLATE',
      classification: 'NEW',
    },
    permit_images: [png],
  };
  for (const currentRole of ['owner', 'admin']) {
    role = currentRole;
    setRole(role, 'properties');
    await evaluate(
      `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ id: 1, role, full_name: role === 'owner' ? 'Property Owner' : 'System Admin', email: role + '@example.test' }))});`,
    );
    await send('Page.navigate', { url: origin + '/dashboard?tab=properties' });
    await ready(role === 'owner' ? '.property-row' : '.admin-property-card');
    if(role === 'owner') {
      await ready('.property-permit-upload');
      assert(await evaluate(`(()=>{const button=document.querySelector('.property-permit-upload'),actions=button.parentElement,css=getComputedStyle(actions);return button.getBoundingClientRect().width >= actions.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-2;})()`),'Upload action must fill the card action width');
      await check('Property permit card grid '+width+'x'+height);checks++;
      if(width===390) await screenshot('property-permit-card-grid-'+width);
      await evaluate(`document.querySelector('.owner-view-toggle [aria-label="List view"]').click()`);
      await ready('.owner-property-list-view');
      await check('Property permit card list '+width+'x'+height);checks++;
      await evaluate(`document.querySelector('.owner-view-toggle [aria-label="Grid view"]').click()`);
      await ready('.property-card-grid[data-view="grid"]');
    }
    assert(
      await evaluate(
        `document.querySelector('.property-permit-label').textContent.includes('${role === 'owner' ? 'Verification needed' : 'Under review'}')`,
      ),
    );
    await evaluate(
      `document.querySelector('${role === 'owner' ? '.property-row' : '.admin-property-card'}').click()`,
    );
    await ready('app-permit-renewal .permit-renewal h3');
    assert(await evaluate(`document.querySelector('.admin-property-details-body').firstElementChild.tagName==='APP-PERMIT-RENEWAL'`), 'Permit action must precede statistics, photos and other information');
    assert(await evaluate(`!document.querySelector('.property-permit-documents').open`), 'Private documents should start collapsed');
    assert(
      await evaluate(
        `document.querySelector('app-permit-renewal').textContent.includes('Existing tenancies and payment records stay accessible')`,
      ),
    );
    await check('Permit ' + role + ' overview ' + width + 'x' + height);
    checks++;
    if (role === 'owner') {
      if(width === 390) await screenshot('property-detail-priority-'+width);
      await evaluate(`document.querySelector('.admin-property-details-close').click()`);
      await ready('.property-permit-upload');
      assert(await evaluate(`document.querySelector('.property-permit-upload').textContent.includes('Upload current permit')`));
      await evaluate(`document.querySelector('.property-permit-upload').click()`);
      await ready('.permit-upload-form');
      assert(await evaluate(`document.activeElement===document.querySelector('.permit-field-grid input')`), 'Direct upload should focus the first form field');
      await evaluate(
        `(()=>{const fields=document.querySelectorAll('.permit-field-grid input'),values=['${year}','${year}-12-31','${year}-01-01','PERMIT-CURRENT','PLATE-CURRENT','RENEWAL'];fields.forEach((el,i)=>{if(!el.readOnly){el.value=values[i];el.dispatchEvent(new Event('input',{bubbles:true}));}});const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('${png.split(',')[1]}'),c=>c.charCodeAt(0))],'permit.png',{type:'image/png'}));const el=document.querySelector('.permit-photo-picker input');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
      await ready('.permit-upload-form app-room-photos');
      assert(
        await evaluate(
          `document.querySelector('.permit-field-grid input[readonly]').value==='${year}-12-31'`,
        ),
      );
      await check('Permit renewal upload ' + width + 'x' + height);
      checks++;
      if (width === 390) await screenshot('permit-renewal-owner-' + width);
      await evaluate(`document.querySelector('.permit-upload-form .permit-primary').click()`);
      await ready('.permit-pending');
      assert(
        await evaluate(
          `![...document.querySelectorAll('app-permit-renewal button')].some(b=>b.textContent.includes('Verify permit'))`,
        ),
      );
      await check('Permit under review ' + width + 'x' + height);
      checks++;
    } else {
      await evaluate(
        `[...document.querySelectorAll('.permit-pending button')].find(b=>b.textContent.includes('Verify permit')).click()`,
      );
      await ready('.permit-review input[type=checkbox]');
      assert(await evaluate(`document.querySelector('.permit-review .permit-primary').disabled`));
      await evaluate(`document.querySelector('.permit-check input').click()`);
      await ready('.permit-review .permit-primary:not(:disabled)');
      await evaluate(`document.querySelector('.permit-review .permit-primary').click()`);
      await ready('app-action-confirmation dialog[open]');
      await check('Permit verification confirmation ' + width + 'x' + height);
      checks++;
      if (width === 390) await screenshot('permit-renewal-admin-confirmation-' + width);
      await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
      await ready('.permit-state[data-status=valid]');
      assert(await evaluate(`!document.querySelector('.permit-pending')`));
      assert(await evaluate(`!document.querySelector('.permit-history')`), 'Verified permits should collapse to a compact status');
      await check('Permit verified ' + width + 'x' + height);
      checks++;
      await evaluate(`document.querySelector('.permit-toggle').click()`);
      await ready('.permit-history');
      await check('Permit management expanded ' + width + 'x' + height);
      checks++;
    }
  }
  assert.equal(writes.length, 2);
  console.log('PASS annual permit renewal ' + width + 'x' + height);
  return checks;
}
module.exports = { response, run };

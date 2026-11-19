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
    await ready(role === 'owner' ? '.owner-property-card' : '.admin-property-card');
    if(role === 'owner') {
      await ready('.property-permit-upload');
      assert(await evaluate(`(()=>{const button=document.querySelector('.property-permit-upload'),actions=button.parentElement,more=actions.querySelector('.owner-property-more'),b=button.getBoundingClientRect(),m=more.getBoundingClientRect(),a=actions.getBoundingClientRect();return b.width>0&&m.width>=36&&b.left>=a.left&&m.right<=a.right+1&&b.right<=m.left;})()`),'Upload and more actions must share a compact, contained row');
      await check('Property permit card grid '+width+'x'+height);checks++;
      if(width===390) await screenshot('property-permit-card-grid-'+width);
      await evaluate(`document.querySelector('.owner-view-toggle [aria-label="List view"]').click()`);
      await ready('.owner-property-records[data-view=list]');
      await check('Property permit card list '+width+'x'+height);checks++;
      await evaluate(`document.querySelector('.owner-view-toggle [aria-label="Grid view"]').click()`);
      await ready('.property-card-grid[data-view="grid"]');
    }
    assert(
      await evaluate(
        `document.querySelector('${role === 'owner'?'.owner-property-permit':'.property-permit-label'}').textContent.includes('${role === 'owner' ? 'Permit required' : 'Under review'}')`,
      ),
    );
    assert(await evaluate(`(()=>{const badge=document.querySelector('${role === 'owner'?'.owner-property-permit':'.property-permit-label'}'),style=getComputedStyle(badge);return badge.dataset.status==='${role === 'owner' ? 'needs_verification' : 'under_review'}'&&${role==='owner'?"style.backgroundColor!=='rgb(234, 240, 255)'":"style.backgroundColor==='rgb(234, 240, 255)'&&style.color==='rgb(52, 91, 154)'"};})()`), 'Submitted permits must use a blue review badge, distinct from verification-needed badges');
    if(role === 'admin' && [1440,390].includes(width)) await screenshot('property-permit-under-review-'+width);
    await evaluate(
      `document.querySelector('${role === 'owner' ? '.owner-property-card' : '.admin-property-card'}').click()`,
    );
    await ready('app-permit-renewal .permit-renewal h3');
    if(role==='admin'){
      assert(await evaluate(`document.querySelector('.admin-property-details-body').lastElementChild.id==='admin-property-permit-section'&&document.querySelector('.admin-property-permit-jump').textContent.includes('Under review')`),'Admin permit review belongs at the bottom with a visible header shortcut');
      await evaluate(`document.querySelector('.admin-property-permit-jump').click()`);
      await evaluate(`new Promise(resolve=>setTimeout(resolve,350))`);
      assert(await evaluate(`document.activeElement.id==='admin-property-permit-section'`),'The header permit shortcut must focus the review region');
    }
    assert(await evaluate(`(()=>{const panel=document.querySelector('app-permit-renewal'),help=panel.querySelector('.permit-notice-help');return panel.querySelector('.permit-notice').textContent.trim()==='Listings hidden until verified.'&&!help.open&&help.textContent.includes('${role === 'admin' ? 'Rooms at this property are hidden from tenant browsing' : 'Your rooms are hidden from tenant browsing'}');})()`), 'The compact notice must keep the detailed role-appropriate explanation behind the information control');
    await evaluate(`document.querySelector('.permit-notice-help summary').click()`);
    assert(await evaluate(`(()=>{const help=document.querySelector('.permit-notice-help'),r=help.querySelector('.permit-notice-help-content').getBoundingClientRect();return help.open&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()`),'Permit visibility help must open within the viewport');
    await evaluate(`document.querySelector('.permit-notice-help summary').click()`);
    assert(await evaluate(role==='admin'?`document.querySelector('.admin-property-details-body').lastElementChild.querySelector('app-permit-renewal')!==null`:`document.querySelector('.admin-property-details-body').firstElementChild.tagName==='APP-PERMIT-RENEWAL'`), 'Admin permit review stays last while owner permit actions retain their priority');
    assert(await evaluate(role==='admin'?`!document.querySelector('.permit-history').open`:`!document.querySelector('.property-permit-documents').open`), 'Permit documents and history should start collapsed');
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
      assert(await evaluate(`document.querySelector('.property-permit-upload').textContent.includes('Upload permit')`));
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
      assert(await evaluate(`document.querySelectorAll('app-permit-renewal .permit-state[data-status=under_review]').length===1`), 'Only one review badge should appear in the permit panel');
      assert(await evaluate(`(()=>{const card=document.querySelector('.permit-renewal'),facts=card.querySelector('.permit-submission-facts'),preview=card.querySelector('.permit-document-preview'),f=facts.getBoundingClientRect(),p=preview.getBoundingClientRect();return card.querySelector('h3').textContent.includes('Mayor')&&card.querySelector('h3').textContent.includes('${year}')&&!card.querySelector('header small')&&facts.textContent.includes('PERMIT-CURRENT')&&facts.textContent.includes('PLATE-CURRENT')&&facts.textContent.includes('Renewal')&&facts.textContent.includes('Dec 31, ${year}')&&(innerWidth>650?p.left>=f.right-1:p.top>=f.bottom-1)&&preview.querySelector('.room-photo-stage').getBoundingClientRect().height<=142&&card.getBoundingClientRect().height<=(innerWidth>650?380:570);})()`),'Compact permit fields and a small document preview must sit side by side on desktop and stack on mobile');
      await screenshot('permit-card-compact-'+width);
      await evaluate(`document.querySelector('.permit-document-preview .photo-open').click()`);
      await ready('.permit-document-preview .room-photo-viewer[open]');
      assert(await evaluate(`(()=>{const d=document.querySelector('.permit-document-preview .room-photo-viewer'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.querySelector('.photo-viewer-stage img');})()`),'The compact preview must still open the full permit document');
      await evaluate(`document.querySelector('.permit-document-preview .photo-viewer-close').click()`);
      await ready('.permit-document-preview:not(:has(dialog))');
      const reviewHeight=await evaluate(`document.querySelector('.admin-property-details-body').scrollHeight`);
      await evaluate(`(()=>{const button=document.querySelector('.permit-pending .permit-danger');button.focus({preventScroll:true});button.click();})()`);
      await ready('app-action-confirmation dialog[open] textarea');
      assert(await evaluate(`!document.querySelector('.permit-renewal .permit-review')&&document.activeElement.classList.contains('action-cancel')&&document.querySelector('app-action-confirmation .action-confirm').disabled`), 'Correction should open a focused popup with a required reason, without an inline editor');
      assert.equal(await evaluate(`document.querySelector('.admin-property-details-body').scrollHeight`),reviewHeight,'Correction popup must not extend the property details');
      await evaluate(`(()=>{const reason=document.querySelector('.permit-review textarea');reason.value='Please upload a clearer permit photo';reason.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await ready('app-action-confirmation .action-confirm:not(:disabled)');
      await check('Permit correction popup ' + width + 'x' + height); checks++;
      await screenshot('permit-correction-popup-'+width);
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
      await ready('app-permit-renewal:not(:has(app-action-confirmation))');
      assert.equal(writes.length,1,'Escape must not submit a correction');
      assert(await evaluate(`!!document.querySelector('.admin-property-details')&&document.activeElement===document.querySelector('.permit-pending .permit-danger')`),'Escape closes only the review popup and restores its trigger');
      await evaluate(`document.querySelector('.permit-pending .permit-danger').click()`);
      await ready('app-action-confirmation dialog[open] textarea');
      assert(await evaluate(`document.querySelector('.permit-review textarea').value===''`),'Reopening a cancelled correction starts with a clean form');
      await evaluate(`document.querySelector('app-action-confirmation .editor-decision-close').click()`);
      await ready('app-permit-renewal:not(:has(app-action-confirmation))');
      await evaluate(
        `(()=>{const button=[...document.querySelectorAll('.permit-pending button')].find(b=>b.textContent.includes('Verify permit'));button.focus({preventScroll:true});button.click();})()`,
      );
      await ready('app-action-confirmation dialog[open]');
      assert(await evaluate(`!!document.querySelector('app-action-confirmation .permit-review input[type=checkbox]')&&document.querySelector('app-action-confirmation .action-confirm').disabled&&!document.querySelector('.permit-renewal .permit-review')`),'Verification checklist belongs inside the confirmation popup');
      assert.equal(await evaluate(`document.querySelector('.admin-property-details-body').scrollHeight`),reviewHeight,'Verification popup must not extend the property details');
      await evaluate(`document.querySelector('.permit-review-check input').click()`);
      await ready('app-action-confirmation .action-confirm:not(:disabled)');
      assert.equal(writes.length,1,'Document checkbox alone must not verify the permit');
      await check('Permit verification confirmation ' + width + 'x' + height);
      checks++;
      await screenshot('permit-renewal-admin-confirmation-' + width);
      await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
      await ready('.permit-state[data-status=valid]');
      assert(await evaluate(`!document.querySelector('.permit-pending')`));
      assert(await evaluate(`!!document.querySelector('.permit-history')&&!document.querySelector('.permit-history').open&&!document.querySelector('.permit-toggle')`), 'Verified permits should show Review history directly without Manage or Less');
      await check('Permit verified ' + width + 'x' + height);
      checks++;
      await evaluate(`document.querySelector('.permit-history > summary').click()`);
      assert(await evaluate(`document.querySelector('.permit-history').open&&document.querySelector('.permit-history').textContent.includes('Approved')`),'Review history should expand directly and include the verified submission');
      if([1440,390].includes(width)) await screenshot('permit-review-history-direct-'+width);
      await check('Permit review history expanded ' + width + 'x' + height);
      checks++;
    }
  }
  assert.equal(writes.length, 2);
  console.log('PASS annual permit renewal ' + width + 'x' + height);
  return checks;
}
module.exports = { response, run };

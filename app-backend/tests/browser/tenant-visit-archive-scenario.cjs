const assert = require('node:assert/strict');
let rows = [];
function response(endpoint, request) {
  if (endpoint === '/api/visits' && request.method === 'GET') return rows;
  if (endpoint === '/api/visits/mine/archive') {
    const data = JSON.parse(request.postData);
    assert.equal(data.confirmAction, true);
    data.visits.forEach((selected) => {
      const visit = rows.find((row) => row.id === selected.id);
      assert.equal(visit.status, selected.expectedStatus);
      assert(visit.tenant_archive_eligible);
      visit.tenant_archived_at = data.archived ? '2026-11-16T00:00:00Z' : null;
    });
    return {
      archived: data.archived,
      visits: data.visits.map((selected) => ({
        id: selected.id,
        tenant_archived_at: rows.find((row) => row.id === selected.id).tenant_archived_at,
      })),
    };
  }
  if (endpoint === '/api/visits/mine/bulk' && request.method === 'DELETE') {
    const data = JSON.parse(request.postData);
    assert.equal(data.confirmAction, true);
    const removed = rows.filter((row) => data.ids.includes(row.id));
    assert(removed.every((row) => ['declined', 'cancelled'].includes(row.status)));
    rows = rows.filter((row) => !data.ids.includes(row.id));
    return removed.map((row) => ({ id: row.id }));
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
  owner,
  setRole,
}) {
  rows = ['pending', 'approved', 'declined', 'cancelled', 'approved', 'declined'].map(
    (status, index) => ({
      id: index + 1,
      tenant_id: 2,
      owner_id: 1,
      room_number: String(101 + index),
      room_type: 'bedspace',
      boarding_house_id: 1,
      boarding_house_name: 'Garden House',
      owner_name: 'Garden Owner',
      owner_email: 'owner@example.test',
      tenant_name: 'Maria Tenant',
      status,
      preferred_visit_date: index === 4 ? '2020-01-01' : '2099-01-01',
      preferred_visit_time: '12:00',
      created_at: '2026-11-01T00:00:00Z',
      message: 'Please share the viewing instructions.',
      tenant_archive_eligible: [2, 3, 4, 5].includes(index),
      tenant_archived_at: index === 5 ? '2026-11-15T00:00:00Z' : null,
    }),
  );
  setRole('tenant', 'visits');
  let checks = 0;
  await evaluate(
    `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({ ...owner, id: 2, role: 'tenant', full_name: 'Maria Tenant' }))});`,
  );
  await send('Page.navigate', { url: origin + '/dashboard?tab=visits' });
  const scope =
    width <= 700
      ? '.tenant-visit-mobile-list .visit-mobile-card'
      : '.tenant-visits-table tbody .visit-request-record';
  await ready(scope + ' .visit-archive-action');
  await check(`tenant visit archive list ${width}x${height}`);
  checks++;
  assert.equal(await evaluate(`document.querySelectorAll('${scope}').length`), 5);
  assert.deepEqual(
    await evaluate(
      `[...document.querySelectorAll('${scope}')].map(row=>!!row.querySelector('.visit-archive-action'))`,
    ),
    [false, false, true, true, true],
  );
  assert.deepEqual(
    await evaluate(
      `[...document.querySelectorAll('${scope}')].map(row=>!!row.querySelector('.visit-delete-action'))`,
    ),
    [false, false, true, true, false],
  );
  await evaluate(
    `document.querySelectorAll('${scope}')[2].querySelector('input[type=checkbox]').click();document.querySelectorAll('${scope}')[3].querySelector('input[type=checkbox]').click()`,
  );
  await ready('.visit-bulk-archive');
  assert(
    await evaluate(
      `document.querySelector('.visit-bulk-archive').textContent.includes('(2)')&&document.querySelector('.visit-bulk-delete').textContent.includes('(2)')`,
    ),
  );
  await check(`tenant visit archive bulk toolbar ${width}x${height}`);
  checks++;
  if ([1920, 390, 320, 844].includes(width)) await screenshot(`tenant-visit-archive-list-${width}`);
  await evaluate(`document.querySelector('.visit-bulk-archive').click()`);
  await ready('app-action-confirmation dialog[open]');
  assert(await evaluate(`!!document.querySelector('app-action-confirmation dialog.action-section-confirmation header h2') && document.querySelectorAll('#action-confirm-title').length === 1 && getComputedStyle(document.querySelector('.action-section-heading h2')).color === 'rgb(255, 255, 255)'`));
  await check(`tenant visit archive confirmation ${width}x${height}`);
  checks++;
  assert(await evaluate(`document.activeElement.classList.contains('action-cancel')`));
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 4,
    y: 4,
    button: 'left',
    clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 4,
    y: 4,
    button: 'left',
    clickCount: 1,
  });
  assert(await evaluate(`!!document.querySelector('app-action-confirmation dialog[open]')`));
  if ([1920, 390, 320, 844].includes(width))
    await screenshot(`tenant-visit-archive-confirm-${width}`);
  await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
  await ready('.main-content>.notice');
  assert.equal(await evaluate(`document.querySelectorAll('${scope}').length`), 3);
  await evaluate(`document.querySelectorAll('.tenant-visit-archive-tabs button')[1].click()`);
  await ready(scope + ' .visit-archive-action');
  assert.equal(await evaluate(`document.querySelectorAll('${scope}').length`), 3);
  await check(`tenant visit archived view ${width}x${height}`);
  checks++;
  await evaluate(
    `document.querySelector('${scope} button:is(.visit-tenant-link,.visit-mobile-title)').click()`,
  );
  await ready('.visit-details-modal');
  assert(
    await evaluate(
      `document.querySelector('.visit-detail-footer .visit-archive-action').textContent.includes('Restore visit')`,
    ),
  );
  await check(`tenant archived visit details ${width}x${height}`);
  assert(await evaluate(`(()=>{const footer=document.querySelector('.tenant-visit-details .visit-detail-footer'),buttons=[...footer.querySelectorAll('button')],last=buttons.at(-1).getBoundingClientRect(),bounds=footer.getBoundingClientRect(),padding=parseFloat(getComputedStyle(footer).paddingRight);return Math.abs(bounds.right-padding-last.right)<2&&buttons.every(button=>{const r=button.getBoundingClientRect();return r.height>=44&&r.left>=bounds.left&&r.right<=bounds.right;});})()`),'Archive/restore and delete buttons align to the bottom-right and remain usable');
  checks++;
  if ([1920, 390, 320, 844].includes(width))
    await screenshot(`tenant-visit-archived-details-${width}`);
  await evaluate(
    `document.querySelector('.visit-details-modal .modal-close').click();document.querySelectorAll('${scope} input[type=checkbox]').forEach(input=>input.click())`,
  );
  await ready('.visit-bulk-archive');
  await evaluate(`document.querySelector('.visit-bulk-archive').click()`);
  await ready('app-action-confirmation dialog[open]');
  assert(
    await evaluate(
      `document.querySelector('#action-confirm-title').textContent.includes('Restore 3')`,
    ),
  );
  await evaluate(`document.querySelector('app-action-confirmation .action-confirm').click()`);
  await ready('.tenant-visits-table .empty');
  assert.equal(await evaluate(`document.querySelectorAll('${scope}').length`), 0);
  await check(`tenant empty archived visits ${width}x${height}`);
  checks++;
  await evaluate(`document.querySelectorAll('.tenant-visit-archive-tabs button')[0].click()`);
  await ready(scope + ' .visit-delete-action');
  await evaluate(`document.querySelector('${scope} .visit-delete-action').click()`);
  await ready('.visit-delete-confirm');
  assert(await evaluate(`!!document.querySelector('.tenant-visit-delete-confirmation.confirmation-card') && !document.querySelector('.tenant-visit-delete-confirmation .modal-close') && document.querySelector('.visit-delete-keep').textContent.trim() === 'Cancel'`));
  await check(`tenant visit delete confirmation ${width}x${height}`);
  checks++;
  if ([1920, 390, 320, 844].includes(width))
    await screenshot(`tenant-visit-delete-confirm-${width}`);
  await evaluate(`document.querySelector('.visit-delete-confirm').click()`);
  await ready(scope + ' .visit-delete-action');
  assert.equal(await evaluate(`document.querySelectorAll('${scope}').length`), 5);
  return checks;
}
module.exports = { response, run };

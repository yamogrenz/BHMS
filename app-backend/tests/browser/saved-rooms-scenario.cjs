const assert = require('node:assert/strict');
let savedIds = new Set();
function response(endpoint, request) {
  if (endpoint === '/api/rooms/saved') return { roomIds: [...savedIds] };
  const match = /^\/api\/rooms\/(\d+)\/saved$/.exec(endpoint);
  if (!match) return undefined;
  const roomId = Number(match[1]), saved = request.method === 'PUT';
  saved ? savedIds.add(roomId) : savedIds.delete(roomId);
  return { roomId, saved };
}
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, owner, setRole }) {
  savedIds.clear();setRole('tenant','');
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
  await send('Page.navigate',{url:origin+'/browse'});
  await ready('.room-save:not(:disabled)');
  await check(`browse Save buttons ${width}x${height}`);
  await evaluate(`document.querySelector('.room-save').click()`);
  await ready('.room-save[aria-pressed="true"]:not(:disabled)');
  assert.deepEqual([...savedIds],[1]);
  assert(await evaluate(`!document.querySelector('.room-details-card')`),'Saving must not open the room details');
  await evaluate(`document.querySelector('.room-card .photo').click()`);await ready('.detail-save');
  assert(await evaluate(`document.querySelector('.detail-save').getAttribute('aria-pressed')==='true'`));
  await check(`saved room details ${width}x${height}`);
  await evaluate(`document.querySelector('.browse-room-dialog .modal-close').click();document.querySelectorAll('.room-save')[1].click()`);
  await ready('.room-card:nth-child(2) .room-save[aria-pressed="true"]:not(:disabled)');
  await evaluate(`document.querySelector('.browse-back').click()`);
  await ready('.sidebar .nav-item');
  assert(await evaluate(`[...document.querySelectorAll('.sidebar .nav-item')].some(button=>button.textContent.includes('Saved rooms'))`));
  await evaluate(`[...document.querySelectorAll('.sidebar .nav-item')].find(button=>button.textContent.includes('Saved rooms')).click()`);
  await ready('.saved-rooms-page .room-card:nth-child(2)');
  assert.equal(await evaluate(`document.querySelectorAll('.saved-rooms-page .room-card').length`),2);
  await check(`tenant Saved rooms tab ${width}x${height}`);
  assert(await evaluate(`document.querySelector('.saved-rooms-page .room-card:nth-child(2) .book').disabled`),'Saving a full room must not enable booking');
  if ([1920,390,320].includes(width)) await screenshot('tenant-saved-rooms-'+width);
  await evaluate(`document.querySelector('.saved-rooms-page .room-save').click()`);
  await ready('.saved-rooms-page .room-card:only-child');
  assert.deepEqual([...savedIds],[2]);
  // The app correctly clears legacy localStorage auth; seed only the mock
  // session adapter before reload, as it has no real cookie-backed server.
  await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role:'tenant'}))});`);
  await send('Page.reload');await ready('.saved-rooms-page .room-save:not(:disabled)');
  assert.equal(await evaluate(`document.querySelectorAll('.saved-rooms-page .room-card').length`),1);
  await evaluate(`document.querySelector('.saved-rooms-page .room-card .photo').click()`);
  await ready('.browse-room-dialog');await check(`dashboard saved room details ${width}x${height}`);
  await evaluate(`document.querySelector('.browse-room-dialog .modal-close').click();document.querySelector('.saved-rooms-page .room-save').click()`);
  await ready('.saved-rooms-page .browse-empty');
  assert.equal(savedIds.size,0);
  await check(`empty Saved rooms ${width}x${height}`);
  await evaluate(`document.querySelector('.saved-rooms-page .browse-empty .browse-back').click()`);
  await ready('.browse-navigation');
  console.log(`PASS save, details, sidebar navigation, reload, removal, and empty state ${width}x${height}`);
  return 5;
}
module.exports={response,run};

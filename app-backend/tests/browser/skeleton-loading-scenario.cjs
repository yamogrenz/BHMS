const assert = require('node:assert/strict');
let route = null, pending = [];
function hold(nextRoute) { route = nextRoute; pending = []; }
function intercept(request, complete) {
  if (request.method !== 'GET' || new URL(request.url).pathname !== route) return false;
  pending.push(complete); return true;
}
async function release(failed = false) { route = null; const callbacks = pending.splice(0); assert(callbacks.length, 'A real API response must be held'); for (const complete of callbacks) await complete(failed); }
async function run({send,evaluate,ready,screenshot,origin,width,height,setRole}) {
  let checks=0;
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function loaded(selector) {
    await ready(selector);
    for(let i=0;i<80;i++){if(await evaluate(`!document.querySelector('main > section[aria-label="Loading dashboard content"]')`))return;await wait(50);}
    throw new Error('Skeleton did not settle');
  }
  async function checkSkeleton(label) {
    await ready('app-loading-skeleton');await wait(700);
    const states=await evaluate(`Array.from(document.querySelectorAll('app-loading-skeleton')).filter(e=>e.getBoundingClientRect().height>0).map(e=>{const r=e.getBoundingClientRect();return {label:e.getAttribute('aria-label'),role:e.getAttribute('role'),busy:e.getAttribute('aria-busy'),left:r.left,right:r.right,width:r.width,decorative:e.querySelector('.skeleton')?.getAttribute('aria-hidden'),controls:e.querySelectorAll('button,input,a').length};})`);
    assert(states.length, label+': visible skeleton');
    for(const state of states){assert.equal(state.role,'status');assert.equal(state.busy,'true');assert.equal(state.decorative,'true');assert.equal(state.controls,0);assert(state.width>0&&state.left>=-1&&state.right<=width+1,label+': fits horizontal viewport '+JSON.stringify(state));}
    assert(await evaluate(`Array.from(document.querySelectorAll('app-loading-skeleton .block')).some(e=>getComputedStyle(e,'::after').animationName.includes('skeleton-shimmer'))`),label+': shimmer');
    checks++;
  }
  const user=role=>({id:role==='owner'?1:role==='admin'?3:2,role,full_name:'Skeleton '+role,email:role+'@example.test',email_verified_at:'2026-11-01T00:00:00Z',owner_verification_status:'approved'});
  async function navigate(role,tab,endpoint,selector,failure=false) {
    setRole(role,tab);hold(endpoint);
    await evaluate(`localStorage.setItem('bhms_token','skeleton-fixture');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user(role)))});`);
    await send('Page.navigate',{url:origin+'/dashboard'+(tab==='overview'?'':'?tab='+tab)});
    await checkSkeleton(role+' '+tab);
    if(tab==='overview'&&role==='tenant')await screenshot('skeleton-overview-'+width);
    await release(failure);await loaded(selector);checks++;
  }
  for(const role of ['tenant','owner','admin']){
    const cases=role==='admin'?[['overview','/api/users','app-admin-overview'],['users','/api/users','.users-records-card'],['properties','/api/boarding-houses/manage','.admin-properties-card']]:[
      ['overview','/api/payments',role==='owner'?'app-owner-overview':'app-tenant-overview'],
      ['bookings','/api/bookings',role==='owner'?'.owner-bookings-table':'app-tenant-bookings'],
      ['visits','/api/visits','.visit-requests-table'],
      ['leases','/api/leases',role==='owner'?'app-owner-leases':'app-tenant-leases'],
      ['payments','/api/payments',role==='owner'?'.owner-payments-card':'app-tenant-payments']];
    for(const [tab,endpoint,selector]of cases)await navigate(role,tab,endpoint,selector);
  }
  // Slow public browsing should not briefly announce no rooms.
  setRole('tenant','');await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user('tenant')))});`);hold('/api/rooms');await send('Page.navigate',{url:origin+'/browse'});await checkSkeleton('Room browsing');
  assert(await evaluate(`!document.querySelector('.browse-empty')`));await screenshot('skeleton-room-browse-'+width);await release();await loaded('.room-card');checks++;
  // A failed request must end loading and reveal feedback rather than shimmer forever.
  await navigate('owner','rooms','/api/rooms/mine','.owner-room-grid',true);
  assert(await evaluate(`!document.querySelector('main > section[aria-label="Loading dashboard content"]')`));checks++;
  // Reduced motion removes the shimmer but keeps the loading placeholder visible.
  setRole('tenant','');await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user('tenant')))});`);hold('/api/rooms');await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await send('Page.navigate',{url:origin+'/browse'});await ready('app-loading-skeleton');
  assert(await evaluate(`Array.from(document.querySelectorAll('app-loading-skeleton .block')).every(e=>getComputedStyle(e,'::after').animationName==='none')`));checks++;
  await release();await ready('.room-card');await send('Emulation.setEmulatedMedia',{features:[]});
  console.log('PASS skeleton loading '+width+'x'+height+': '+checks+' checks');return checks;
}
module.exports={intercept,run};

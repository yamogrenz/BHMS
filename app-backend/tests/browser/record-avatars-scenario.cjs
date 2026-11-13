const assert=require('node:assert/strict');
const portrait='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="#d9eee7"/><path d="M21 160a59 59 0 0 1 118 0" fill="#176f67"/><circle cx="80" cy="65" r="35" fill="#d9a47e"/><path d="M44 61c-7-49 83-55 73 3L99 41 74 48 50 69Z" fill="#263d43"/><path d="M70 84q10 9 20 0" fill="none" stroke="#8a503c" stroke-width="4" stroke-linecap="round"/></svg>').toString('base64');
function enrich(value,photo){
  photo=portrait;
  if(Array.isArray(value))return value.map(row=>enrich(row,photo));
  if(!value||typeof value!=='object')return value;
  const result=Object.fromEntries(Object.entries(value).map(([key,item])=>[key,enrich(item,photo)]));
  if('tenant_name'in result)result.tenant_profile_image=photo;
  if('owner_name'in result)result.owner_profile_image=photo;
  if('full_name'in result)result.profile_image=photo;
  if('contact_name'in result)result.contact_photo=photo;
  return result;
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  let checks=0;
  require('./maintenance-scenario.cjs').response('/api/maintenance',{method:'POST',postData:JSON.stringify({clientRequestId:'avatar-check',title:'Door handle repair',description:'A loose door handle.',category:'structural',priority:'normal'})});
  async function start(role,tab){
    setRole(role,tab);const user={id:role==='admin'?9:role==='owner'?7:1,full_name:role==='owner'?'Alex Owner':role==='admin'?'Admin User':'Maria Tenant',email:role+'@example.test',role};
    await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))})`);
    await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});await ready('.dashboard-toolbar');
  }
  async function clickVisible(selector){await ready(selector);assert(await evaluate(`(()=>{const node=[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>{const r=el.getBoundingClientRect();return r.width&&r.height});if(!node)return false;node.scrollIntoView({block:'center',behavior:'instant'});node.click();return true;})()`),'Expected visible '+selector);}
  async function viewer(scope,label,parent){
    const before=await evaluate(`location.href`);await clickVisible(scope+' app-profile-avatar .person-avatar');await ready('.person-photo-viewer[open]');
    assert(await evaluate(`document.querySelector('.person-photo-viewer').matches(':modal')`),'Profile viewer must appear above the record');
    const bounds=await evaluate(`(()=>{const r=document.querySelector('.person-photo-viewer').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};})()`);
    assert(bounds.left>=-1&&bounds.right<=width+1&&bounds.top>=-1&&bounds.bottom<=height+1,'Large profile photo must stay inside the screen');
    await check(label+' viewer '+width);
    if(label==='booking details')await screenshot('record-profile-viewer-'+width);
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    await ready('body:not(:has(.person-photo-viewer))');
    assert(await evaluate(`!document.querySelector('.person-photo-viewer')`),label+' viewer must close');assert.equal(await evaluate('location.href'),before);
    if(parent)assert(await evaluate(`!!document.querySelector(${JSON.stringify(parent)})`),'Closing the photo must preserve the full details card');
    assert(await evaluate(`document.activeElement.classList.contains('person-avatar')`),'Focus must return to the avatar');checks++;
  }
  for(const [tab,records,details]of [
    ['bookings','.owner-bookings-table .booking-tenant-details,.booking-mobile-card','.owner-booking-details'],
    ['visits','.visit-tenant-link,.visit-mobile-title','.owner-visit-details'],
    ['leases','app-owner-leases .lease-record','.lease-details-modal'],
    ['payments','.payment-records-table tbody tr,.owner-payment-record','.payment-details-card'],
  ]){
    await start('owner',tab);await ready('app-profile-avatar .person-avatar');
    await viewer('.main-content',tab+' record');assert.equal(await evaluate(`!!document.querySelector(${JSON.stringify(details)})`),false,'A photo click must not also open the record');
    await clickVisible(records);await ready(details);await viewer(details,tab==='bookings'?'booking details':tab+' details',details);
    if(tab==='bookings')await screenshot('booking-profile-identity-'+width);
  }
  await start('owner','maintenance');await ready('.maintenance-record');
  await viewer('.maintenance-record','maintenance record');await clickVisible('.maintenance-record');await ready('.maintenance-detail-grid');await viewer('.maintenance-detail-grid','maintenance details','.maintenance-detail-grid');
  await start('tenant','visits');await ready('.main-content app-profile-avatar .person-avatar');await viewer('.main-content','tenant visit owner');
  await start('admin','users');await ready('.users-identity app-profile-avatar,.users-mobile-identity app-profile-avatar');await viewer('.main-content','admin users');
  await clickVisible('.users-identity strong,.users-mobile-identity strong');await ready('.account-review');await viewer('.account-review','account details','.account-review');
  await start('admin','properties');await ready('.main-content app-profile-avatar .person-avatar');await viewer('.main-content','property owner');
  await start('owner','messages');await ready('.conversation-item app-profile-avatar');await viewer('.conversation-list','chat contact');
  await clickVisible('.conversation-item .conversation-summary');await ready('.chat-thread-heading');await viewer('.chat-thread-heading','chat header','.chat-thread-heading');
  console.log('PASS '+width+'x'+height+': record avatars, close-up viewing, parent preservation and chat navigation');return checks;
}
module.exports={enrich,run};

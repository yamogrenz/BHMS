const assert=require('node:assert/strict');
const cases=[
 ['owner','bookings','.owner-bookings-card'],['owner','visits','.owner-visits-card'],
 ['owner','leases','.owner-leases-card'],['owner','rooms','.owner-inventory-card'],
 ['owner','payments','.owner-payments-card'],['owner','maintenance','.maintenance-owner'],
 ['tenant','bookings','.tenant-bookings-card'],['tenant','visits','.tenant-visits-card'],
 ['tenant','leases','.tenant-leases-card'],['tenant','maintenance','.maintenance-tenant'],
 ['admin','users','.users-records-card'],['admin','properties','.admin-properties-card'],
 ['tenant','browse','.tenant-browse'],['owner','messages','.messenger'],['tenant','messages','.messenger'],
];
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
 let checks=0;
 const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
 const layout=async label=>{await check(label+' '+width+'x'+height);checks++;};
 for(const [role,tab,container] of cases.filter(item=>(!process.argv.includes('--browse-search-only')||item[1]==='browse')&&(!process.argv.includes('--visit-filters-only')||item[1]==='visits'))){
  setRole(role,tab);
  await evaluate('localStorage.setItem("bhms_token","filter-layout");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify({id:1,role,full_name:'Filter User',email:role+'@example.test'}))+');');
  await send('Page.navigate',{url:origin+(tab==='browse'?'/browse':'/dashboard?tab='+tab)});
  // Admin properties uses the shared properties card class rather than a role-specific host.
  await ready(tab==='properties'&&role==='admin'?'.admin-properties-grid':container);
  await ready('app-responsive-filters.dashboard-filter-tools .filter-search-button');
  await layout(role+' '+tab+' toolbar');
  assert(await evaluate('(()=>{const b=document.querySelector("app-responsive-filters.dashboard-filter-tools .filter-search-button"),r=b.getBoundingClientRect();return r.width>=36&&r.height>=36&&r.left>=0&&r.right<=innerWidth+1})()'),role+' '+tab+': visible search icon');
  const searchBefore=await evaluate('(()=>{const r=document.querySelector("app-responsive-filters.dashboard-filter-tools .filter-search-button").getBoundingClientRect();return {x:r.x,y:r.y}})()');
  if(tab==='visits'){
   assert(await evaluate('(()=>{const heading=document.querySelector(".visit-record-heading"),title=heading.querySelector("h3").getBoundingClientRect(),search=heading.querySelector(".filter-search-button").getBoundingClientRect(),r=heading.getBoundingClientRect();return Math.abs(search.right-r.right)<=2&&Math.abs((title.top+title.height/2)-(search.top+search.height/2))<=12})()'),'Visit tools share the title row and align with its right edge');
  }
  await click('app-responsive-filters.dashboard-filter-tools .filter-search-button');
  await ready('.filter-inline-input');
  await layout(role+' '+tab+' inline search');
  assert(await evaluate('!document.querySelector(".filter-panel[role=dialog]")'),role+' '+tab+': search never opens filter dialog');
  const inputRect=await evaluate('(()=>{const input=document.querySelector(".filter-inline-input"),r=input.getBoundingClientRect(),icon=input.closest(".filter-mobile-bar").querySelector(".filter-search-button").getBoundingClientRect();return {input:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width},icon:{left:icon.left,right:icon.right,top:icon.top,bottom:icon.bottom}}})()');
  const fits=inputRect.input.width>=100&&inputRect.input.left>=0&&inputRect.input.right<=inputRect.icon.left+1&&inputRect.input.bottom<=inputRect.icon.bottom+2&&inputRect.input.top>=inputRect.icon.top-2&&inputRect.input.right<=width;
  if(Math.abs(inputRect.icon.left-searchBefore.x)>1||Math.abs(inputRect.icon.top-searchBefore.y)>1)await screenshot('search-anchor-'+role+'-'+tab+'-'+width);
  assert(Math.abs(inputRect.icon.left-searchBefore.x)<=1&&Math.abs(inputRect.icon.top-searchBefore.y)<=1,role+' '+tab+': search icon stays anchored when expanded: '+JSON.stringify({before:searchBefore,after:inputRect.icon}));
  if(!fits)await screenshot('record-filter-inline-debug');
  assert(fits,role+' '+tab+': inline input fits left of search icon '+JSON.stringify(inputRect));
  if(tab==='browse'&&[390,1440].includes(width))await screenshot('browse-search-anchored-'+width);
  await evaluate('(()=>{const input=document.querySelector(".filter-inline-input");input.value="no-matching-record-filter-test";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click('app-responsive-filters.dashboard-filter-tools .filter-search-button');
  assert(await evaluate('!document.querySelector(".filter-inline-input")'),'Search collapses');
  await click('app-responsive-filters.dashboard-filter-tools .filter-search-button');
  await ready('.filter-inline-input');
  assert(await evaluate('document.querySelector(".filter-inline-input").value==="no-matching-record-filter-test"'),'Search query remains after collapse');
  {
   const anchor=await evaluate('(()=>{const r=document.querySelector(".filter-search-button").getBoundingClientRect();return {x:r.x,y:r.y}})()');
   if(Math.abs(anchor.x-searchBefore.x)>1||Math.abs(anchor.y-searchBefore.y)>1)await screenshot('browse-search-active-query-debug');
   assert(Math.abs(anchor.x-searchBefore.x)<=1&&Math.abs(anchor.y-searchBefore.y)<=1,role+' '+tab+': search remains anchored with an active query: '+JSON.stringify({before:searchBefore,after:anchor}));
  }
  await evaluate('(()=>{const input=document.querySelector(".filter-inline-input");input.value="";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click('app-responsive-filters.dashboard-filter-tools .filter-search-button');
  const collapsed=await evaluate('document.querySelector(".filter-search-button").getBoundingClientRect().toJSON()');
  assert(Math.abs(collapsed.x-searchBefore.x)<=1&&Math.abs(collapsed.y-searchBefore.y)<=1,role+' '+tab+': search icon stays anchored when collapsed');
  if(tab!=='messages'){
   await click('app-responsive-filters.dashboard-filter-tools .filter-summary');await ready('.filter-panel[role="dialog"]');
   await layout(role+' '+tab+' filter choices');
   assert(await evaluate('!document.querySelector(".filter-panel[role=dialog] input[type=search]")'),'Filter dialog excludes search');
   assert(await evaluate('(()=>{const panel=document.querySelector(".filter-panel[role=dialog]"),r=panel.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&panel.scrollWidth<=panel.clientWidth+1})()'),'Filter choices fit viewport');
   if(tab==='visits'){
    assert(await evaluate('(()=>{const fields=[...document.querySelectorAll(".filter-panel[role=dialog] .visit-filter-bar label")].map(el=>el.getBoundingClientRect());return fields.length===2&&Math.abs(fields[0].left-fields[1].left)<=1&&Math.abs(fields[0].width-fields[1].width)<=1&&fields[1].top>=fields[0].bottom})()'),'Visit filter choices use the shared full-width stacked fields');
    if([390,320,1440].includes(width))await screenshot('visit-filter-'+role+'-panel-'+width);
   }
   // Exercise an actual filter binding, then restore its first option without clearing search.
   const selected=await evaluate('(()=>{const select=document.querySelector(".filter-panel[role=dialog] select");if(!select||select.options.length<2)return null;const value=select.value;select.value=select.options[1].value;select.dispatchEvent(new Event("change",{bubbles:true}));return value;})()');
   if(selected!==null)await evaluate('(()=>{const select=document.querySelector(".filter-panel[role=dialog] select");select.value='+JSON.stringify(selected)+';select.dispatchEvent(new Event("change",{bubbles:true}));})()');
   if([390,320,1440].includes(width)&&['rooms','users','payments'].includes(tab))await screenshot('record-filter-'+role+'-'+tab+'-panel-'+width);
   await click('.filter-panel[role="dialog"] .filter-close');
  }
  if([390,320,1440].includes(width)&&['maintenance','bookings','visits','leases','rooms','users','properties','payments'].includes(tab))await screenshot('record-filter-'+role+'-'+tab+'-'+width);
  console.log('PASS '+role+' '+tab+' '+width+'x'+height+': compact controls, inline search and separate choices');
 }
 if(!process.argv.includes('--browse-search-only')&&!process.argv.includes('--visit-filters-only')){
  setRole('tenant','payments');
  await evaluate('localStorage.setItem("bhms_token","filter-layout");localStorage.setItem("bhms_user",'+JSON.stringify(JSON.stringify({id:1,role:'tenant',full_name:'Filter User',email:'tenant@example.test'}))+');');
  await send('Page.navigate',{url:origin+'/dashboard?tab=payments'});
  await ready('.payment-search-toggle');
  const before=await evaluate('document.querySelector(".payment-search-toggle").getBoundingClientRect().toJSON()');
  await click('.payment-search-toggle');await ready('.payment-history-search');
  await layout('tenant payments inline search');
  const after=await evaluate('(()=>{const icon=document.querySelector(".payment-search-toggle").getBoundingClientRect(),input=document.querySelector(".payment-history-search").getBoundingClientRect();return {icon:icon.toJSON(),input:input.toJSON()}})()');
  assert(Math.abs(before.x-after.icon.x)<=1&&Math.abs(before.y-after.icon.y)<=1,'Tenant payments search stays anchored: '+JSON.stringify({before,after}));
  assert(after.input.width>=100&&after.input.left>=0&&after.input.right<=after.icon.left,'Tenant payment search input fits left of its icon');
  await click('.payment-search-toggle');
 }
 return checks;
}
module.exports={run};

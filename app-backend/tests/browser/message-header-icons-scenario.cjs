const assert=require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,owner}){
 let checks=0;
 for(const role of ['owner','tenant'])for(const tab of ['bookings','visits']){
  setRole(role,tab);
  await evaluate(`localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({...owner,role}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab='+tab});
  const target=tab==='bookings'?(role==='owner'?'.booking-record,.booking-mobile-card':'.tenant-booking-row'):(role==='owner'?'.visit-request-record,.visit-mobile-card':'.tenant-visits-table .visit-tenant-link,.tenant-visit-mobile-list .visit-mobile-title');
  await ready(target);
  await evaluate(`[...document.querySelectorAll('${target}')].find(el=>el.getClientRects().length).click()`);
  const dialog=tab==='bookings'?(role==='owner'?'.owner-booking-details':'.tenant-booking-dialog'):'.visit-details-modal';
  await ready(dialog+' .record-message-icon');
  const layout=await evaluate(`(()=>{const d=document.querySelector('${dialog}'),h=d.querySelector('header'),m=h.querySelector('.record-message-icon'),c=h.querySelector('.record-header-close'),r=m.getBoundingClientRect(),x=c.getBoundingClientRect(),b=d.getBoundingClientRect(),title=h.querySelector('h2').getBoundingClientRect();return {message:r.toJSON(),close:x.toJSON(),dialog:b.toJSON(),title:title.toJSON(),label:m.getAttribute('aria-label'),tooltip:m.title,svg:!!m.querySelector('svg'),text:m.textContent.trim(),count:d.querySelectorAll('.record-message-icon').length,footerMessage:!!d.querySelector('footer .record-message-icon,footer .tenant-message,footer .owner-booking-message,footer .visit-message,footer .visit-message-owner'),disabled:m.disabled};})()`);
  assert.equal(layout.label,role==='owner'?'Message tenant':'Message property');
  assert.equal(layout.tooltip,layout.label);assert(layout.svg&&!layout.text&&!layout.disabled&&layout.count===1&&!layout.footerMessage,JSON.stringify(layout));
  const {message:m,close:x,dialog:d,title:t}=layout;
  assert(m.width>=44&&m.height>=44&&x.width>=44&&x.height>=44&&Math.abs(m.top-x.top)<2&&x.left-m.right>=5&&m.left>=d.left&&x.right<=d.right+1&&m.top>=0&&x.bottom<=height&&t.right<=m.left+1,'Header icons must fit beside X without covering the title: '+JSON.stringify(layout));
  await check(`${role} ${tab} header icons ${width}x${height}`);checks++;
  if([1440,390,320,844].includes(width))await screenshot(`${role}-${tab}-message-icon-${width}`);
  await evaluate(`document.querySelector('${dialog} .record-message-icon').click()`);await ready(role==='owner'?'.browse-message[open] .recipient strong':'.browse-message[open] .audience-help');
  assert(await evaluate(`location.search.includes('tab=${tab}')&&!!document.querySelector('${dialog}')`),'Opening a message must preserve the record and tab');
  await check(`${role} ${tab} message composer ${width}x${height}`);checks++;
  await evaluate(`document.querySelector('.browse-message .dismiss').click()`);
  assert(await evaluate(`!!document.querySelector('${dialog}')&&!document.querySelector('.browse-message[open]')`),'Closing the composer must preserve the details');
  await evaluate(`document.querySelector('${dialog} .record-header-close').click()`);
  assert(await evaluate(`!document.querySelector('${dialog}')`),'X must still close the record');
 }
 console.log(`PASS owner/tenant booking and visit message icons ${width}x${height}`);return checks;
}
module.exports={run};

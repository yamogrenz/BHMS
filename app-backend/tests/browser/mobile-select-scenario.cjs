const assert = require('node:assert/strict');
async function run({ send, evaluate, ready, check, screenshot, origin, width, height, setRole }) {
  let checks=0;
  setRole('tenant');
  await evaluate(`localStorage.setItem('bhms_token','dropdown-layout');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:2,role:'tenant',full_name:'Alex Tenant',email:'tenant@example.test'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard?tab=payments'});
  await ready('.tenant-payments-card');
  const mobile=width<=700;
  const click=async selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  async function pointer(selector) {
    const point=await evaluate(`(()=>{const s=document.querySelector(${JSON.stringify(selector)});s.scrollIntoView({block:'center'});const r=s.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  }
  async function keys(key,code=key,keyCode=key==='Escape'?27:key==='Enter'?13:40) {
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:keyCode});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:keyCode});
  }
  async function bounds(label,scroll=false) {
    await ready('.mobile-select-dialog[open]');
    await check(`dropdown ${label} ${width}x${height}`);checks++;
    assert(await evaluate(`(()=>{const d=document.querySelector('.mobile-select-dialog'),r=d.getBoundingClientRect(),l=d.querySelector('.mobile-select-options'),o=d.querySelector('.mobile-select-option');return d.matches(':modal')&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&l.scrollWidth<=l.clientWidth+1&&parseFloat(getComputedStyle(o).fontSize)===14&&${scroll?'l.scrollHeight>l.clientHeight':'true'};})()`),'Dropdown must fit the viewport, use 14px choices and scroll long lists');
  }
  if (mobile) { await click('.tenant-payments-card .filter-summary');await ready('.filters-expanded .filter-panel'); }
  if(width>850) {
    // Desktop keeps its native picker. A synthetic click avoids opening an OS popup in the harness.
    await click('.tenant-payment-filters select');assert(await evaluate(`!document.querySelector('.mobile-select-dialog[open]')`));console.log('PASS desktop native dropdown unchanged');return 1;
  }
  await pointer('.tenant-payment-filters select');await bounds('payment status');
  if(width===400)await screenshot('mobile-payment-status-choices');
  await keys('Escape');await ready('.tenant-payment-filters select');
  assert(await evaluate(`!document.querySelector('.mobile-select-dialog[open]')&&${mobile?"document.querySelector('.filters-expanded')!==null":"true"}`),'Escape must dismiss only the choices');
  await pointer('.tenant-payment-filters select');await bounds('choose status');
  await evaluate(`Array.from(document.querySelectorAll('.mobile-select-option')).find(o=>o.textContent.trim().startsWith('Paid')).click()`);
  assert(await evaluate(`document.querySelector('.tenant-payment-filters select').value==='paid'&&!document.querySelector('.mobile-select-dialog[open]')`));
  if(mobile)await click('.tenant-payments-card .filter-show-results');await ready('.tenant-payment-records');
  assert(await evaluate(`document.querySelector('.tenant-payment-count').textContent.trim()==='4 / 12'`),'Choosing status must update the Angular filter');
  await click('.pay-room-fee');await ready('.rent-receipt-form');
  // Extra fixtures stay in the local DOM only: exercise optgroups, long labels and disabled options.
  await evaluate(`(()=>{const s=document.querySelector('.rent-receipt-form select'),g=document.createElement('optgroup');g.label='More leased rooms';for(let i=0;i<40;i++){const o=new Option('Room '+(200+i)+' · A property with a long address and barangay name','test-'+i);o.disabled=i===0;g.append(o);}s.append(g);})()`);
  await pointer('.rent-receipt-form select');await bounds('long room list',true);
  assert(await evaluate(`document.querySelector('.mobile-select-option:disabled')!==null`));
  await keys('End','End',35);
  assert(await evaluate(`(()=>{const l=document.querySelector('.mobile-select-options');return l.scrollTop>0;})()`),'Keyboard navigation must scroll the long list');
  if(width===320)await screenshot('mobile-room-long-choices');
  await keys('Escape');await ready('.payment-flow-modal');assert(await evaluate(`!document.querySelector('.mobile-select-dialog[open]')&&document.querySelector('.payment-flow-modal')!==null`));
  await pointer('.rent-receipt-form select');await bounds('resize');
  await send('Emulation.setDeviceMetricsOverride',{width,height:Math.min(height,260),deviceScaleFactor:1,mobile:false});await new Promise(resolve=>setTimeout(resolve,150));
  assert(await evaluate(`(()=>{const r=document.querySelector('.mobile-select-dialog').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1;})()`),'Choices must shrink when viewport height changes');
  await keys('Escape');
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await click('.payment-modal-close');
  await evaluate(`(()=>{const d=document.createElement('dialog');d.className='native-dropdown-fixture';d.style.cssText='width:calc(100vw - 32px);max-width:400px;max-height:90dvh;box-sizing:border-box';const label=document.createElement('label');label.textContent='Property';const s=document.createElement('select');s.className='nested-property-select';s.style.cssText='display:block;width:100%;min-height:44px';for(let i=0;i<30;i++)s.add(new Option('Property '+i,'property-'+i));label.append(s);d.append(label);document.body.append(d);d.showModal();})()`);
  await pointer('.nested-property-select');await bounds('native parent dialog',true);
  assert(await evaluate(`(()=>{const d=document.querySelector('.mobile-select-dialog'),r=d.getBoundingClientRect();return document.elementFromPoint(r.left+20,r.top+20)?.closest('.mobile-select-dialog')===d;})()`),'Choice picker must appear above a native parent dialog');
  await keys('Escape');assert(await evaluate(`document.querySelector('.native-dropdown-fixture').open&&!document.querySelector('.mobile-select-dialog[open]')`));
  await evaluate(`document.querySelector('.native-dropdown-fixture').close();document.querySelector('.native-dropdown-fixture').remove()`);
  console.log(`PASS ${width}x${height}: bounded choices, real pointer input, Angular filtering, scrolling, keyboard and nested forms`);
  return checks;
}
module.exports={run};

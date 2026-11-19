const assert = require('node:assert/strict');

// Click the exposed backdrop with a real pointer, then check the same popup and
// its entries survived. Reused by the existing role-specific browser flows.
module.exports = async function checkPersistentPopup({evaluate,send,wait},label) {
  const point=await evaluate(`(()=>{
    const selector='dialog[open]:not(.owner-property-action-menu),[aria-modal="true"],.toolbar-panel';
    const visible=element=>element.getClientRects().length&&getComputedStyle(element).visibility!=='hidden'&&!element.closest('[inert]');
    const surfaces=[...document.querySelectorAll(selector)].filter(visible);
    const focused=document.activeElement?.closest(selector);
    const card=focused&&visible(focused)?focused:surfaces.reverse().find(element=>{
      const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    });
    if(!card)return null;
    const r=card.getBoundingClientRect();
    const point=[[2,2],[innerWidth-3,2],[2,innerHeight-3],[innerWidth-3,innerHeight-3]].find(([x,y])=>{
      if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return false;
      const hit=document.elementFromPoint(x,y);
      return card.tagName==='DIALOG'?hit===card:!!hit&&/(overlay|backdrop)/.test(hit.className);
    });
    if(!point)return null;
    window.__persistentCard=card;
    window.__persistentFocus=document.activeElement;
    window.__persistentFields=[...card.querySelectorAll('input:not([type=file]),textarea,select')].map(field=>[field,field.value,field.checked]);
    return{x:point[0],y:point[1]};
  })()`);
  if(!point)return false;
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  await wait(60);
  const state=await evaluate(`(()=>{const card=window.__persistentCard;return{
    open:!!card?.isConnected&&card.getClientRects().length>0&&(card.tagName!=='DIALOG'||card.open),
    entries:window.__persistentFields.every(([field,value,checked])=>field.isConnected&&field.value===value&&field.checked===checked)
  };})()`);
  assert(state.open,label+': clicking outside must keep the popup open');
  assert(state.entries,label+': clicking outside must preserve form entries');
  await evaluate(`if(window.__persistentFocus?.isConnected)window.__persistentFocus.focus({preventScroll:true})`);
  return true;
};

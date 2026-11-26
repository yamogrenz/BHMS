const assert = require('node:assert/strict');
const records = ['paid','refunded','pending'].map((status,index)=>({id:91+index,booking_id:11,booking_reference:'BK-ACK-11',amount:600,payment_for:'rent',payment_method:'cash',payment_status:status,submitted_by_role:'tenant',rent_month:'2026-11',reference_number:'PAYMENT-REFERENCE-001',room_number:'101',boarding_house_name:'Garden House',tenant_name:'Alex Tenant',tenant_email:'tenant@example.test',created_at:'2026-11-13T02:00:00Z',paid_at:status==='pending'?null:'2026-11-13T03:00:00Z',reviewed_at:status==='pending'?null:'2026-11-13T03:00:00Z'}));
let refundWrites=0;
records.forEach((row,index)=>{row.public_reference='PAY-'+(index+1).toString(16).toUpperCase().padStart(24,'A');});
function response(endpoint,request={}){
  if(endpoint==='/api/payments/91/refund'&&request.method==='POST'){
    const body=JSON.parse(request.postData);assert.equal(body.confirmRefund,true);assert(body.reason.length>=5);
    refundWrites++;records[0]={...records[0],payment_status:'refunded'};return records[0];
  }
  if(endpoint==='/api/payments')return records;
  const match=/^\/api\/payments\/(\d+)(\/acknowledgment)?$/.exec(endpoint);
  if(!match)return;
  const payment=records.find(row=>row.id===Number(match[1]));if(!payment)return;
  if(!match[2])return payment;
  assert.notEqual(payment.payment_status,'pending','Pending payments cannot request an issued receipt');
  return {number:'ACK-2026-000000'+payment.id,issuedAt:'2026-11-13T03:00:00Z',historical:false,tenant:'Alex Tenant',owner:'Alex Owner',confirmedBy:'Alex Owner',method:'cash',reference:'PAYMENT-REFERENCE-001',amount:'600.00',status:payment.payment_status==='refunded'?'refunded':'confirmed',items:[{paymentId:payment.id,bookingReference:'BK-ACK-11',property:'Garden House',room:'101',paymentFor:'rent',period:'2026-11',amount:600,remaining:1400,paidAt:'2026-11-13T03:00:00Z',confirmedAt:'2026-11-13T03:00:00Z',status:payment.payment_status,refunds:payment.payment_status==='refunded'?[{date:'2026-11-13T05:00:00Z',reason:'Money returned to tenant'}]:[]}]};
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  let checks=0;refundWrites=0;records[0]={...records[0],payment_status:'paid'};
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  for(const role of ['tenant','owner']){
    setRole(role,'payments');
    await evaluate(`localStorage.setItem('bhms_token','acknowledgment-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:role==='tenant'?2:7,role,full_name:role==='tenant'?'Alex Tenant':'Alex Owner',email:role+'@example.test'}))});`);
    await send('Page.navigate',{url:origin+'/dashboard?tab=payments'});
    await ready('[data-status="paid"]');
    for(const status of ['paid','refunded','pending']){
      await evaluate(`(()=>{const target=[...document.querySelectorAll('[data-status="${status}"]')].find(el=>el.getClientRects().length&&el.closest('tr,.owner-payment-record,.tenant-payment-record'));if(!target)throw new Error('No visible ${status} payment row');target.closest('tr,.owner-payment-record,.tenant-payment-record').click();})()`);
      await ready('.payment-details-card .payment-detail-heading');
      await click('.payment-record-references summary');
      assert(await evaluate(`document.querySelector('.payment-record-references[open] dd').textContent.includes('PAY-')`),'Payment references display the public reference');
      await click('.payment-record-references summary');
      await check(`payment public reference ${role} ${status} ${width}x${height}`);checks++;
      assert(await evaluate(`!document.querySelector('.payment-history').open`),'Timeline should start collapsed');
      await click('.payment-history summary');assert(await evaluate(`document.querySelector('.payment-history').open`));
      await click('.payment-history summary');assert(await evaluate(`!document.querySelector('.payment-history').open`));
      if(status==='pending'){
        assert(await evaluate(`!document.querySelector('app-payment-acknowledgment')`));
        await click('.payment-modal-close');continue;
      }
      await click('app-payment-acknowledgment .ack-actions button');await ready('.ack-dialog[open] .ack-summary');
      assert(await evaluate(`document.querySelector('.ack-dialog').textContent.includes('Amount received')&&document.querySelector('.ack-dialog').textContent.includes('1,400.00')&&document.querySelector('.ack-dialog').textContent.includes('not a tax invoice')`));
      if(status==='refunded')assert(await evaluate(`document.querySelector('.ack-dialog').textContent.includes('Money returned to tenant')`));
      await check(`acknowledgment ${role} ${status} ${width}x${height}`);checks++;
      if([1440,390,320].includes(width))await screenshot(`payment-acknowledgment-${role}-${status}-${width}`);
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
      await ready('.payment-details-card:not(:has(.ack-dialog))');assert(await evaluate(`!!document.querySelector('.payment-details-card')`),'Closing an acknowledgment keeps the payment open');
      if(role==='owner'&&status==='paid'){
        await click('.payment-refund-trigger');await ready('.refund-form-dialog[open]');assert.equal(refundWrites,0);
        await check(`refund popup ${width}x${height}`);checks++;
        if([1440,390,320].includes(width))await screenshot('refund-form-'+width);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
        await ready('body:not(:has(.refund-form-dialog))');assert(await evaluate(`!!document.querySelector('.payment-details-card')`));
        await click('.payment-refund-trigger');await ready('.refund-form-dialog[open]');
        await evaluate(`(()=>{const form=document.querySelector('.refund-form-dialog');const reason=form.querySelector('textarea');reason.value='Money returned to tenant';reason.dispatchEvent(new Event('input',{bubbles:true}));const consent=form.querySelector('input');consent.checked=true;consent.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await click('.refund-form-continue');await ready('app-action-confirmation dialog[open]');assert.equal(refundWrites,0);
        await check(`refund confirmation ${width}x${height}`);checks++;
        if([390,320].includes(width))await screenshot('refund-confirmation-'+width);
        await click('app-action-confirmation .action-cancel');await ready('body:not(:has(app-action-confirmation))');assert.equal(refundWrites,0);
        assert(await evaluate(`document.querySelector('.refund-form-dialog').open&&document.querySelector('.refund-form-dialog textarea').value==='Money returned to tenant'`));
        await click('.refund-form-continue');await ready('app-action-confirmation dialog[open]');await click('app-action-confirmation .action-confirm');
        await ready('.payment-detail-heading[data-status="refunded"]');assert.equal(refundWrites,1);
      }
      await click('.payment-modal-close');await ready('body:not(:has(.payment-details-card))');
    }
  }
  console.log(`PASS issued acknowledgments, refunds, pending exclusion and nested closing ${width}x${height}`);
  return checks;
}
module.exports={response,run};

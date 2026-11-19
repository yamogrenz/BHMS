const assert=require('node:assert/strict');
const bank={bank_name:'Example Bank With A Longer Name',bank_account_name:'Alex Owner Registered Account',bank_account_number:'001234567890123456',cash_enabled:false,preferred_payment_method:'bank_transfer'};
function response(endpoint){
 if(endpoint==='/api/payments/settings')return [{id:1,name:'Garden House',gcash_account_name:'Alex Owner',gcash_number:'09171234567',...bank,cash_enabled:true}];
 if(endpoint==='/api/payments/monthly-bills')return [{key:'7:test-bank',owner_id:7,...bank,total:'1500.00',items:[{id:'rent:11:2026-11',type:'rent',booking_id:11,room_number:'101',boarding_house_name:'Garden House',month:'2026-11',amount:'1500.00',status:'due_today',can_pay:true}]}];
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
 let checks=0;
 const click=async selector=>{await ready(selector);await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 async function visit(role){setRole(role);const u={id:role==='owner'?7:2,role,full_name:'Alex '+role,email:role+'@example.test'};await evaluate(`localStorage.setItem('bhms_token','receiving-${role}');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(u))});`);await send('Page.navigate',{url:origin+'/dashboard?tab=payments'});}
 async function fits(label){await check('receiving '+label+' '+width+'x'+height);assert(await evaluate(`(()=>{const d=document.querySelector('.payment-flow-modal'),r=d?.getBoundingClientRect();return !r||(r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1)})()`),'Receiving popup must fit viewport');checks++;}
 await visit('owner');await click('.gcash-settings-trigger');await ready('.receiving-editor-section');
 assert(await evaluate(`document.querySelector('#payment-flow-title').textContent.includes('Receiving accounts')&&document.querySelectorAll('.receiving-editor-section').length===3`));
 await fits('owner editor');if([1440,390,320].includes(width))await screenshot('receiving-owner-'+width);
 await evaluate(`(()=>{const a=document.querySelectorAll('.receiving-editor-section input');const input=a[4];input.value='009876543210';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await click('.receiving-account-save');await ready('.payment-confirmation');await fits('save confirmation');
 await click('.payment-confirm-cancel');await click('.payment-modal-close');await ready('app-editor-confirmation');
 // A fresh navigation leaves no real write behind: every API request is mocked by the harness.
 await visit('tenant');await click('.invoice-total button');await ready('app-receiving-instructions .receiving-panel');
 assert(await evaluate(`(()=>{const s=document.querySelector('.payment-field-grid select');return s.options.length===1&&s.value==='bank_transfer'&&document.querySelector('app-receiving-instructions').textContent.includes('001234567890123456')&&document.querySelectorAll('app-receiving-instructions button').length===2})()`),'Tenants must see only the configured bank and copy controls');
 await fits('tenant bank instructions');if([1440,390,320].includes(width))await screenshot('receiving-tenant-'+width);
 await click('.payment-modal-close');return checks;
}
module.exports={response,run};

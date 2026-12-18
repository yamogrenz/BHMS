const assert=require('node:assert/strict');
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole,setMode}) {
  let checks=0;setRole('admin');setMode('normal');
  // Re-prime only the synthetic session adapter before each full page load.
  // The real app deliberately removes legacy localStorage on initialization.
  async function prepareSession(){await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:99,role:'admin',full_name:'Admin',email:'admin@example.test'}))});`);}
  async function navigate(){await prepareSession();await send('Page.navigate',{url:origin+'/dashboard'});await ready('.overview-role-pie');}
  async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);}
  async function layout(label){await check(`admin overview ${label} ${width}x${height}`);checks++;}
  await navigate();await layout('dashboard');
  assert(await evaluate(`document.querySelectorAll('.overview-metric').length===5&&document.querySelectorAll('.overview-chart-card').length===3&&document.querySelectorAll('.overview-growth-month').length===6`));
  assert(await evaluate(`document.querySelector('.overview-metric-icon.managers + div strong').textContent==='2' &&
    document.querySelector('.overview-metric-icon.owners + div strong').textContent==='8' &&
    document.querySelector('.overview-role-pie').getAttribute('aria-label').includes('Managers: 2') &&
    document.querySelectorAll('.overview-growth-bars .managers').length===6 &&
    [...document.querySelectorAll('.overview-chart-data tbody tr td:nth-child(4)')].reduce((sum,td)=>sum+Number(td.textContent),0)===2`),'Manager registrations must be counted separately from owners in both charts and metrics');
  assert(await evaluate(`[...document.querySelectorAll('.overview-metric,.overview-chart-card,.overview-recent-card')].every(c=>c.scrollWidth<=c.clientWidth+1)`));
  if(width>850&&height>=560){
    const metrics=await evaluate(`(()=>{const m=document.querySelector('.main-content'),o=document.querySelector('.admin-overview');return{main:[m.clientHeight,m.scrollHeight],overview:[o.clientHeight,o.scrollHeight],foot:document.querySelector('.overview-footnote').getBoundingClientRect().bottom,charts:[...document.querySelectorAll('.overview-chart-card')].map(c=>({name:c.querySelector('h3').textContent,height:c.clientHeight,scroll:c.scrollHeight})),lists:[...document.querySelectorAll('.overview-recent-list')].map(l=>l.clientHeight)};})()`);
    assert(metrics.main[1]<=metrics.main[0]+1&&metrics.overview[1]<=metrics.overview[0]+1&&metrics.foot<=height+1&&metrics.charts.every(c=>c.scroll<=c.height+1)&&metrics.lists.every(h=>h>=40),'Desktop dashboard must fit without clipping charts and retain usable recent lists: '+JSON.stringify(metrics));
  }
  if([1920,1536,1024,390,320].includes(width))await screenshot(`admin-overview-modern-${width}x${height}`);
  await evaluate(`document.querySelector('.overview-chart-data summary').scrollIntoView({block:'center'});document.querySelector('.overview-chart-data summary').click()`);await ready('.overview-chart-data[open]');await layout('chart values');assert(await evaluate(`document.querySelectorAll('.overview-chart-data tbody tr').length===6`));await click('.overview-chart-data summary');
  await evaluate(`document.querySelector('.overview-account-record').scrollIntoView({block:'center'});document.querySelector('.overview-account-record').click()`);await ready('.account-review');await layout('account details');await click('.account-details-close');
  await evaluate(`document.querySelector('.overview-property-record').scrollIntoView({block:'center'});document.querySelector('.overview-property-record').click()`);await ready('.admin-property-details');await layout('property details');await click('.admin-property-details-close');
  const total=await evaluate(`document.querySelector('.overview-role-pie strong').textContent`);
  await evaluate(`(()=>{const s=document.querySelector('#overview-period');s.value='7';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready('.overview-recent-card');assert(await evaluate(`document.querySelector('.overview-recent-card header p').textContent.includes('last 7 days')&&document.querySelector('.overview-role-pie strong').textContent===${JSON.stringify(total)}`));
  await click('.overview-review-owners');await ready('.users-records-card');await click('.users-records-card .filter-summary');await ready('.filters-expanded .filter-panel');assert(await evaluate(`document.querySelector('.user-filters select').value==='all'&&document.querySelectorAll('.user-filters select')[1].value==='pending'`));await click('.filter-close');
  await navigate();
  if([1440,390].includes(width)){
    setMode('error');await prepareSession();await send('Page.reload');await ready('.overview-error');await layout('failed source');assert(await evaluate(`!document.querySelector('.overview-role-pie')&&document.querySelector('.overview-metric strong').textContent.trim()===String.fromCharCode(0x2014)`));
    setMode('normal');await click('.overview-error button');await ready('.overview-role-pie');
    setMode('empty');await prepareSession();await send('Page.reload');await ready('.overview-role-pie');await layout('empty system');assert(await evaluate(`document.querySelector('.overview-metric strong').textContent.trim()==='0'&&document.querySelector('.admin-overview').textContent.includes('No property listings yet.')`));setMode('normal');
  }
  console.log(`PASS ${width}x${height}: modern admin overview, chart data, records, activity window and review navigation`);return checks;
}
module.exports={run};

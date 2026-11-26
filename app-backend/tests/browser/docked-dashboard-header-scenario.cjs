const assert=require('node:assert/strict');
const pause=()=>new Promise(resolve=>setTimeout(resolve,100));
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  let checks=0;
  const mobile=width<=850;
  const portrait=await evaluate(`(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 240;
    const context = canvas.getContext('2d');
    context.fillStyle = '#176b65';
    context.fillRect(0, 0, 120, 240);
    return canvas.toDataURL();
  })()`);
  for(const role of ['tenant','owner','admin']) {
    setRole(role,'overview');
    const user={id:role==='admin'?99:role==='owner'?1:2,role,full_name:'Header test '+role,email:role+'@example.test',profile_image:portrait};
    await evaluate(`localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify(user))});
      localStorage.setItem('bhms_token','header-fixture');
      localStorage.setItem('kalirent:tutorials:v1:${user.id}:${role}', '{"introduced":true}');`);
    await send('Page.navigate',{url:origin+'/dashboard?tab=overview'});
    await ready('.main-content .toolbar-buttons');
    const tabs=await evaluate(`[...document.querySelectorAll('.sidebar .nav-item')].map((node,index)=>({index,name:node.textContent.trim()})).filter(tab=>!tab.name.includes('Browse rooms'))`);
    for(const tab of tabs) {
      if(mobile) await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);
      await evaluate(`document.querySelectorAll('.sidebar .nav-item')[${tab.index}].click()`);
      await pause();
      await ready('.main-content > :is(.member-dashboard-header,.admin-account-header)');
      if(await evaluate(`document.querySelector('.main-content').scrollWidth>document.querySelector('.main-content').clientWidth+1`)){
        console.log(await evaluate(`(()=>{const main=document.querySelector('.main-content');return JSON.stringify({main:{padding:getComputedStyle(main).padding,display:getComputedStyle(main).display,width:main.clientWidth},children:[...main.children].map(el=>({tag:el.tagName,classes:el.className,width:el.getBoundingClientRect().width,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,padding:getComputedStyle(el).padding,margin:getComputedStyle(el).margin,computedWidth:getComputedStyle(el).width}))})})()`));
        await screenshot('docked-header-overflow-debug');
      }
      await check('Docked header '+role+' '+tab.name+' '+width+'x'+height);checks++;
      const geometry=await evaluate(`(()=>{const main=document.querySelector('.main-content'),header=main.querySelector(':scope > :is(.member-dashboard-header,.admin-account-header)'),nav=document.querySelector('.sidebar');main.scrollTop=0;const h=header.getBoundingClientRect(),n=nav.getBoundingClientRect();return{headerTop:h.top,navBottom:n.bottom,headerHeight:h.height,position:getComputedStyle(header).position};})()`);
      if(mobile) {
        assert(Math.abs(geometry.headerTop-geometry.navBottom)<=1,role+' '+tab.name+' must have no clickable gap: '+JSON.stringify(geometry));
        assert.equal(geometry.position,'sticky');
        assert(geometry.headerHeight>=44);
        await evaluate(`(()=>{const main=document.querySelector('.main-content'),probe=document.createElement('button');probe.id='header-scroll-probe';probe.textContent='Scroll test record';probe.style.cssText='display:block;width:100%;height:1400px;flex:0 0 1400px';main.appendChild(probe);main.scrollTop=Math.min(140,main.scrollHeight-main.clientHeight);})()`);
        await pause();
        const scrolled=await evaluate(`(()=>{const main=document.querySelector('.main-content'),header=main.querySelector(':scope > :is(.member-dashboard-header,.admin-account-header)'),h=header.getBoundingClientRect(),n=document.querySelector('.sidebar').getBoundingClientRect(),m=main.getBoundingClientRect(),right=Math.min(h.right,m.left+main.clientWidth),xs=[h.left+1,(h.left+right)/2,right-1];return{gap:h.top-n.bottom,covered:xs.every((x,index)=>{const el=document.elementFromPoint(x,n.bottom+1);return header.contains(el)||(index===2&&el===main)}),targets:xs.map(x=>{const el=document.elementFromPoint(x,n.bottom+1);return{x,y:n.bottom+1,tag:el?.tagName,classes:el?.className,header:header.contains(el)}})};})()`);
        if(!scrolled.covered) await screenshot('docked-header-hit-failure');
        assert(Math.abs(scrolled.gap)<=1&&scrolled.covered,role+' '+tab.name+' must block record clicks across the seam after scrolling: '+JSON.stringify(scrolled));
        await evaluate(`document.querySelector('#header-scroll-probe').remove();document.querySelector('.main-content').scrollTop=0`);
        await pause();checks++;
      }
      if(tab.index===0) {
        await ready('.toolbar-profile img');
        const avatar=await evaluate(`(async () => {
          const profile = document.querySelector('.toolbar-profile');
          const photo = profile.querySelector('img');
          await photo.decode();
          const chevron = profile.querySelector('.toolbar-profile-chevron');
          const notifications = document.querySelector('[aria-label^="Open notifications"]');
          const header = profile.closest('.member-dashboard-header, .admin-account-header');
          const button = profile.getBoundingClientRect();
          const image = photo.getBoundingClientRect();
          const indicator = chevron.getBoundingClientRect();
          const bell = notifications.getBoundingClientRect();
          const bar = header.getBoundingClientRect();
          const edges = ['top', 'right', 'bottom', 'left'];
          return {
            square: Math.abs(button.width - button.height) <= 1,
            fillsButton: edges.every(edge => Math.abs(button[edge] - image[edge]) <= 1),
            chevronContained: indicator.top >= button.top && indicator.bottom <= button.bottom + 1 &&
              indicator.left >= button.left && indicator.right <= button.right + 1,
            besideNotifications: button.left >= bell.right && Math.abs(button.top - bell.top) <= 1,
            insideHeader: image.top >= bar.top && image.bottom <= bar.bottom && image.right <= bar.right,
            portraitCrop: photo.naturalHeight > photo.naturalWidth && getComputedStyle(photo).objectFit === 'cover',
          };
        })()`);
        assert(Object.values(avatar).every(Boolean),role+' portrait avatar must fit beside Notifications at '+width+'px: '+JSON.stringify(avatar));
        checks++;
        await evaluate(`document.querySelector('[aria-label="Open account menu"]').click()`);
        await ready('.toolbar-panel');await check('Docked header profile '+role+' '+width+'x'+height);checks++;
        if(width===390)await screenshot('docked-header-'+role+'-'+width);
        await evaluate(`document.querySelector('.toolbar-backdrop').click()`);
        assert(await evaluate(`!!document.querySelector('.toolbar-panel')`),'The profile card must stay open on backdrop clicks');
        await evaluate(`document.querySelector('.toolbar-panel-close').click()`);
        if(mobile){await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);await ready('.sidebar-navigation.is-open');assert(await evaluate(`document.querySelector('.main-content').inert`));await evaluate(`document.querySelector('.mobile-navigation-toggle').click()`);}
      }
    }
    console.log('PASS docked shortcut header '+role+' across '+tabs.length+' tabs '+width+'x'+height);
  }
  return checks;
}
module.exports={run};

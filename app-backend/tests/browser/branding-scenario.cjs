const assert = require('node:assert/strict');

async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}) {
  let checks=0;
  for (const [role,route,selector,label] of [
    ['guest','/','.home-nav app-brand-logo','home'],
    ['guest','/auth/login','app-login','login'],
    ['guest','/auth/signup','app-signup','signup'],
    ['tenant','/dashboard','.sidebar-heading app-brand-logo','tenant'],
    ['owner','/dashboard','.sidebar-heading app-brand-logo','owner'],
    ['admin','/dashboard','.sidebar-heading app-brand-logo','admin'],
    ['tenant','/browse','.browse-brand app-brand-logo','browse'],
  ]) {
    setRole(role);
    await evaluate(role==='guest' ? `localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear();` : `localStorage.setItem('bhms_token','layout-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:1,full_name:'Alex Example',email:'alex@example.test',role}))});`);
    await send('Page.navigate',{url:origin+route});
    await ready(selector);
    await check(`KALIrent ${label} ${width}x${height}`); checks++;
    const logos=await evaluate(`(()=>{return [...document.querySelectorAll('app-brand-logo')].filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0).map(el=>{const r=el.getBoundingClientRect(),brand=el.querySelector('[role="img"]');return {name:brand?.getAttribute('aria-label'),width:r.width,left:r.left,right:r.right,mark:el.querySelector('.brand-emblem').getBoundingClientRect().width,wordmark:el.querySelector('.brand-wordmark').getBoundingClientRect().width,images:[...el.querySelectorAll('img')].map(img=>({complete:img.complete,width:img.naturalWidth,src:img.getAttribute('src')}))};});})()`);
    assert(logos.length>0,`${label}: a visible logo is required`);
    assert(logos.every(logo=>logo.name==='KALIrent'&&logo.width>=100&&logo.mark>=21&&logo.wordmark>60&&logo.left>=0&&logo.right<=width+1&&logo.images.every(img=>img.complete&&img.width>0&&img.src==='/assets/branding/kalirent-logo.jpg')),`${label}: the supplied logo must load, remain legible and fit: ${JSON.stringify(logos)}`);
    assert(await evaluate(`document.title.includes('KALIrent')`),`${label}: browser title must use the new name`);
    assert(await evaluate(`document.querySelector('link[rel="icon"]').getAttribute('href')==='assets/branding/kalirent-logo.jpg'`));
    if ([1440,390,320].includes(width)) await screenshot(`kalirent-${label}-${width}`);
  }
  console.log(`PASS ${width}x${height}: KALIrent branding in homepage, authentication, all dashboard roles and browse`);
  return checks;
}
module.exports={run};

const assert = require('node:assert/strict');

function response(endpoint, photo) {
  if (endpoint === '/api/boarding-houses') return [
    {id:1,name:'Kalibo Garden House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan'},
    {id:2,name:'Tigayon Residences',barangay:'Tigayon',municipality:'Kalibo',province:'Aklan'},
  ];
  if (endpoint === '/api/rooms') return [
    {id:99,boarding_house_id:1,boarding_house_name:'Kalibo Garden House',room_number:'999',room_type:'bedspace',monthly_rate:1500,capacity:5,available_slots:0,status:'available',image_urls:[]},
    ...Array.from({length:12},(_,index)=>({id:index+1,boarding_house_id:index===11?2:1,boarding_house_name:index===0?'Kalibo Garden House With A Longer Registered Property Name':'Kalibo Garden House',room_number:index===0?'room 101':String(101+index),room_type:index===10?'studio':'bedspace',monthly_rate:1500+index*300,capacity:5,available_slots:4,status:'available',description:index===0?'A furnished room with bright windows and a quiet shared study area. '.repeat(12):'A comfortable room with Wi-Fi and shared amenities.',image_urls:index%3===2&&index!==11?[]:[photo,photo+'?second']})),
    ...[50000,65000].map((rate,index)=>({id:201+index,boarding_house_id:1,boarding_house_name:'Kalibo Garden House',room_number:String(201+index),room_type:'transient',monthly_rate:0,nightly_rate_cents:rate,capacity:3,status:'available',image_urls:[photo]})),
  ];
  return [];
}

async function run({send,evaluate,ready,check,screenshot,origin,width,height}) {
  let checks=0;
  await evaluate(`localStorage.removeItem('bhms_token');localStorage.removeItem('bhms_user');sessionStorage.clear();localStorage.removeItem('bhms_rooms_cache');localStorage.removeItem('bhms_properties_cache');`);
  await send('Page.navigate',{url:origin});
  await ready('.home-room-card');
  assert.equal(await evaluate(`document.querySelectorAll('.home-room-card').length`),8);
  assert(await evaluate(`!document.querySelector('.home-room-card .full-badge') && ![...document.querySelectorAll('.home-room-card h3')].some(title=>title.textContent.includes('999'))`),'Full rooms must be excluded before the eight-room limit');
  await check(`home preview ${width}x${height}`); checks++;
  const geometry=await evaluate(`(()=>{const cards=[...document.querySelectorAll('.home-room-card')];return cards.map(card=>({width:card.clientWidth,scroll:card.scrollWidth,button:card.querySelector('button').getBoundingClientRect().height}));})()`);
  assert(geometry.every(card=>card.scroll<=card.width+1&&card.button>=39),'Cards and buttons must remain readable without horizontal overflow');
  if (height >= 560) {
    assert(await evaluate(`document.querySelector('#rooms-heading').getBoundingClientRect().bottom < innerHeight`),'The room list heading must be visible below the hero');
  }
  assert(await evaluate(`[...document.querySelectorAll('.home-room-photo')].every(photo => getComputedStyle(photo).aspectRatio === '16 / 9')`),'Room photos must use the same crop across viewports');
  const photoLoads = selector => evaluate(`(async () => {
    const img = document.querySelector(${JSON.stringify(selector)});
    if (!img || new URL(img.src).origin !== location.origin) return false;
    img.loading = 'eager';
    try { await img.decode(); return img.naturalWidth > 0; }
    catch { return false; }
  })()`);
  assert(await photoLoads('.home-room-photo img'), 'The homepage thumbnail must load from the website origin');
  if ([1920,390,320].includes(width)) await screenshot(`home-top-${width}`);
  const homeUrl = await evaluate('location.href');
  await evaluate(`document.querySelector('.hero-secondary').click()`);
  assert(await evaluate(`new Promise(resolve => {
    const start = performance.now();
    const checkScroll = () => {
      const guide = document.getElementById('list-your-property');
      const top = guide.getBoundingClientRect().top;
      if (scrollY > 0 && top >= 0 && top < innerHeight / 2 && document.activeElement === guide) resolve(true);
      else if (performance.now() - start > 1800) resolve(false);
      else requestAnimationFrame(checkScroll);
    };
    checkScroll();
  })`), 'Owner setup should scroll to and focus the guide');
  assert.equal(await evaluate('location.href'), homeUrl, 'Owner setup should not add a URL fragment');

  await evaluate(`document.documentElement.setAttribute('data-before-home-reload', '')`);
  await send('Page.reload');
  await ready('html:not([data-before-home-reload]) .home-room-card');
  assert.equal(await evaluate('scrollY'), 0, 'Reload after viewing the owner guide should start at the top');

  if ([1920, 390].includes(width)) {
    await evaluate(`history.replaceState(history.state, '', '?source=fixture#list-your-property');
      document.getElementById('list-your-property').scrollIntoView({behavior:'instant'});
      document.documentElement.setAttribute('data-before-home-reload', '')`);
    await send('Page.reload');
    await ready('html:not([data-before-home-reload]) .home-room-card');
    assert.deepEqual(await evaluate(`({search:location.search,hash:location.hash,scroll:scrollY})`), {
      search:'?source=fixture', hash:'', scroll:0,
    }, 'Reloading an old guide URL should clear its fragment and return to the top');
  }
  await ready('#how-it-works');
  await evaluate(`document.querySelector('#how-it-works').scrollIntoView({block:'start'})`);
  assert(await evaluate(`(() => {
    const guide = document.querySelector('#how-it-works');
    const [tenant, owner] = guide.querySelectorAll('.home-guide-card');
    const first = tenant.getBoundingClientRect(), second = owner.getBoundingClientRect();
    const correctlyStacked = innerWidth <= 700 ? second.top >= first.bottom : second.left >= first.right;
    return guide.previousElementSibling.id === 'rooms' && correctlyStacked &&
      [tenant, owner].every(card => card.querySelectorAll('li').length === 3 && card.scrollWidth <= card.clientWidth + 1);
  })()`), 'Both three-step guides must fit below the listings');
  await check(`homepage role guides ${width}x${height}`); checks++;
  await ready('#about');
  await evaluate(`document.querySelector('#about').scrollIntoView({block:'start'})`);
  assert(await evaluate(`document.querySelector('#about').textContent.includes('KALIrent Support')`));
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.home-footer-links a')].map(link => link.getAttribute('href'))`), ['/privacy', '/terms']);
  await check(`homepage about and footer ${width}x${height}`); checks++;
  if ([1920,390,320].includes(width)) await screenshot(`home-about-${width}`);
  await evaluate(`document.querySelector('.home-explore-button').scrollIntoView({block:'center'});document.querySelector('.home-explore-button').focus();document.querySelector('.home-explore-button').click();`);
  await ready('.booking-modal[open]');
  assert(await evaluate(`document.querySelector('.booking-modal').matches(':modal') && document.querySelector('#signup-prompt-title').textContent.includes('Sign up to explore more rooms') && document.querySelector('#signup-prompt-copy').textContent.includes('You need a tenant account')`));
  assert(await evaluate(`!document.querySelector('.booking-modal .modal-dismiss') && !document.querySelector('.booking-modal').textContent.includes('Keep browsing the preview')`));
  await check(`home signup prompt ${width}x${height}`); checks++;
  assert(await evaluate(`(()=>{const d=document.querySelector('.booking-modal'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1;})()`));
  if ([1920,390,320].includes(width)) await screenshot(`home-signup-${width}`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
  await ready('.home-explore-button');
  const escapeState=await evaluate(`({closed:!document.querySelector('.booking-modal'),open:document.querySelector('.booking-modal')?.open,active:document.activeElement?.className})`);
  assert(escapeState.closed&&escapeState.active.includes('home-explore-button'),'Escape must restore focus to Explore more: '+JSON.stringify(escapeState));
  await evaluate(`document.querySelector('#rooms').scrollIntoView({block:'start'})`);
  if (width<=700) {await evaluate(`document.querySelector('.filter-summary').click()`); await ready('.filters-expanded .filter-panel');}
  const selectBudget = label => evaluate(`(() => {
    const field = document.querySelector('.home-budget');
    field.value = Array.from(field.options).find(option => option.text.includes(${JSON.stringify(label)})).value;
    field.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  await selectBudget('1,500 / month');
  await ready('.home-room-card .home-room-rent');
  assert(await evaluate(`document.querySelectorAll('.home-room-card').length === 1 && document.querySelector('.home-room-card h3').textContent.includes('101') && document.querySelector('.home-room-rent').textContent.includes('/ month')`), 'Monthly cap must include the exact price and exclude daily rooms');
  await selectBudget('500 / day');
  await ready('.home-room-card .home-room-rent');
  assert(await evaluate(`document.querySelectorAll('.home-room-card').length === 1 && document.querySelector('.home-room-card h3').textContent.includes('201') && document.querySelector('.home-room-rent').textContent.includes('/ day')`), 'Daily cap must convert cents and exclude monthly rooms and higher daily rates');
  await evaluate(`document.querySelector('.room-filters select').value='studio';document.querySelector('.room-filters select').dispatchEvent(new Event('change',{bubbles:true}))`);
  await ready('.home-budget');
  assert(await evaluate(`document.querySelector('.home-budget').selectedOptions[0].text === 'Any budget'`), 'Switching to a monthly room type must clear an incompatible daily budget');
  if (width<=700) await evaluate(`document.querySelector('.filter-show-results').click()`);
  if (width<=700) {await evaluate(`document.querySelector('.filter-summary').click()`); await ready('.filters-expanded .filter-panel');}
  await evaluate(`(()=>{const field=document.querySelector('.room-filters select');field.value='studio';field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  if (width<=700) await evaluate(`document.querySelector('.filter-show-results').click()`);
  await ready('.home-room-card');
  assert(await evaluate(`document.querySelectorAll('.home-room-card').length===1 && document.querySelector('.home-room-card h3').textContent.includes('111')`),'Filters must find rooms outside the original eight');
  await check(`home filtered preview ${width}x${height}`); checks++;
  if (width<=700) {await evaluate(`document.querySelector('.filter-summary').click()`);await ready('.filters-expanded .filter-panel');}
  await evaluate(`(()=>{const fields=document.querySelectorAll('.room-filters select');fields[0].value='all';fields[0].dispatchEvent(new Event('change',{bubbles:true}));fields[1].value='Tigayon';fields[1].dispatchEvent(new Event('change',{bubbles:true}));})()`);
  if (width<=700) await evaluate(`document.querySelector('.filter-show-results').click()`);
  await ready('.home-room-card');
  assert(await evaluate(`document.querySelectorAll('.home-room-card').length===1 && document.querySelector('.home-room-card h3').textContent.includes('112')`));
  await evaluate(`document.querySelector('.home-room-card').focus()`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'});
  await ready('.public-room-modal[open]');
  assert(await photoLoads('.public-photo-open img'), 'The room details must load the uploaded photo');
  await check(`home room details ${width}x${height}`); checks++;
  assert(await evaluate(`document.querySelector('.public-room-modal').matches(':modal') && document.querySelector('.public-room-location').textContent.includes('Tigayon')`));
  await evaluate(`document.querySelector('.public-gallery-arrow.right').click()`);
  assert(await evaluate(`document.querySelector('.public-gallery>span').textContent.includes('2 / 2')`));
  if ([1920,390,320].includes(width)) await screenshot(`home-room-details-${width}`);
  await evaluate(`document.querySelector('.public-photo-open').focus();document.querySelector('.public-photo-open').click()`);
  await ready('.room-photo-viewer[open]');
  assert(await photoLoads('.photo-viewer-stage img'), 'The enlarged room photo must load');
  assert(await evaluate(`document.querySelector('.room-photo-viewer').matches(':modal') && document.querySelector('.room-photo-viewer header').textContent.includes('Photo 2 of 2') && document.querySelector('.photo-viewer-stage img').src.endsWith('?second')`),'Larger viewer must open the selected detail photo');
  await check(`home larger room photo ${width}x${height}`); checks++;
  assert(await evaluate(`(()=>{const d=document.querySelector('.room-photo-viewer'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1;})()`));
  if ([1920,390,320].includes(width)) await screenshot(`home-larger-photo-${width}`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowLeft',code:'ArrowLeft'});
  await ready('.room-photo-viewer[open]');
  assert(await evaluate(`document.querySelector('.room-photo-viewer header').textContent.includes('Photo 1 of 2')`));
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
  await ready('.public-room-modal[open] .public-photo-open');
  const returnedPhoto=await evaluate(`({closed:!document.querySelector('.room-photo-viewer'),details:document.querySelector('.public-room-modal')?.matches(':modal'),focus:document.activeElement?.className,count:document.querySelector('.public-gallery>span')?.textContent})`);
  assert(returnedPhoto.closed&&returnedPhoto.details&&returnedPhoto.focus.includes('public-photo-open')&&returnedPhoto.count.includes('2 / 2'),'Closing larger viewer must preserve room details and restore photo focus: '+JSON.stringify(returnedPhoto));
  await evaluate(`document.querySelector('.public-modal-actions .public-book').click()`);
  await ready('.booking-modal[open]');
  assert(await evaluate(`document.querySelector('#signup-prompt-title').textContent.includes('Create a tenant account')`));
  await evaluate(`document.querySelector('.booking-modal .modal-close').click()`);
  assert(await evaluate(`!document.querySelector('.booking-modal') && document.querySelector('.public-room-modal').matches(':modal')`));
  await evaluate(`document.querySelector('.public-room-modal .modal-close').click()`);
  await evaluate(`document.querySelector('.home-explore-button').click()`);
  await ready('.booking-modal[open]');
  await evaluate(`document.querySelector('.home-signup-action').click()`);
  await ready('app-signup');
  assert(await evaluate(`location.pathname==='/auth/signup'`));
  console.log(`PASS ${width}x${height}: eight-room preview, filters, room details and signup prompt`);
  return checks;
}
module.exports={response,run};

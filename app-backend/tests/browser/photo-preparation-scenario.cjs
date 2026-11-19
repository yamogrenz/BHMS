const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require(path.resolve(__dirname,'../../../app-ui/node_modules/typescript'));
const source=fs.readFileSync(path.resolve(__dirname,'../../../app-ui/src/app/services/photo-preparation.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
let uploads=0;
function response(endpoint,request,photo){
  if(endpoint==='/api/images'&&request.method==='POST'){uploads++;return {file_url:photo};}
}
async function run({send,evaluate,ready,check,screenshot,origin,width,height,setRole}){
  setRole('owner','overview');uploads=0;
  await evaluate(`localStorage.setItem('bhms_token','photo-preparation-test');localStorage.setItem('bhms_user',${JSON.stringify(JSON.stringify({id:7,role:'owner',full_name:'Photo Owner',email:'owner@example.test'}))});`);
  await send('Page.navigate',{url:origin+'/dashboard'});await ready('.toolbar-profile');
  await evaluate(`(()=>{const exports={};${compiled}\nwindow.__photoPreparation=exports;})()`);
  const result=await evaluate(`(async()=>{
    const canvas=document.createElement('canvas');canvas.width=4100;canvas.height=4000;const context=canvas.getContext('2d');
    const data=context.createImageData(canvas.width,canvas.height);let random=123456789;
    for(let index=0;index<data.data.length;index+=4){for(let channel=0;channel<3;channel++){random^=random<<13;random^=random>>>17;random^=random<<5;data.data[index+channel]=random&255;}data.data[index+3]=255;}
    context.putImageData(data,0,0);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));canvas.width=canvas.height=0;
    const original=new File([blob],'large-camera.png',{type:'image/png'});window.__largePhoto=original;
    const prepared=await window.__photoPreparation.preparePhoto(original,2*1024*1024),bitmap=await createImageBitmap(prepared);
    const result={original:original.size,prepared:prepared.size,type:prepared.type,width:bitmap.width,height:bitmap.height};bitmap.close();return result;
  })()`);
  assert(result.original>50*1024*1024&&result.original<=100*1024*1024,'The real source photo exceeds the old source cap and fits the new one');
  assert(result.prepared>0&&result.prepared<=2*1024*1024,'Prepared photo fits the smallest server cap');
  assert(result.width<=2000&&result.height<=2000);assert.equal(result.type,'image/webp');
  await evaluate(`document.querySelector('.toolbar-profile').click()`);await ready('.toolbar-upload-photo');
  await evaluate(`document.querySelector('.toolbar-upload-photo').click()`);await ready('.profile-photo-dialog[open]');
  await evaluate(`(()=>{const input=document.querySelector('.profile-photo-dialog input[type=file]'),files=new DataTransfer();files.items.add(window.__largePhoto);input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await ready('.profile-photo-dialog .photo-remove');
  assert(await evaluate(`!document.querySelector('.photo-save').disabled&&!document.querySelector('.photo-error')`),'Large profile photo becomes ready after preparation');
  const preview=await evaluate(`(async()=>{const image=document.querySelector('.photo-preview img');await image.decode();return {width:image.naturalWidth,height:image.naturalHeight};})()`);
  assert(preview.width<=2000&&preview.height<=2000);
  await check(`large photo prepared for upload ${width}x${height}`);await screenshot('large-photo-prepared-'+width);
  await evaluate(`document.querySelector('.photo-save').click()`);await ready('body:not(:has(.profile-photo-dialog[open]))');assert.equal(uploads,1);
  setRole('owner','rooms');
  await evaluate(`[...document.querySelectorAll('.sidebar .nav-item')].find(button=>button.textContent.includes('Rooms')).click()`);await ready('.rooms-page .dashboard-add-button');
  await evaluate(`document.querySelector('.rooms-page .dashboard-add-button').click()`);await ready('.add-room-card');
  await evaluate(`(()=>{for(const[name,value]of Object.entries({house:'1',roomNumber:'photo-test',roomType:'single'})){const field=document.querySelector('.add-room-card [name="'+name+'"]');field.value=value;field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));}document.querySelector('.room-create-next').click();})()`);await ready('.add-room-card [name=rate]');
  await evaluate(`(()=>{const field=document.querySelector('.add-room-card [name=rate]');field.value='1500';field.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.room-create-next').click();})()`);await ready('.add-room-card [name=roomPhotos]');
  await evaluate(`(()=>{window.__photoBlobSizes=new Map();window.__originalCreatePhotoUrl=URL.createObjectURL;URL.createObjectURL=blob=>{const url=window.__originalCreatePhotoUrl.call(URL,blob);window.__photoBlobSizes.set(url,blob.size);return url;};})()`);
  await evaluate(`(()=>{const input=document.querySelector('.add-room-card [name=roomPhotos]'),files=new DataTransfer();files.items.add(window.__largePhoto);input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await ready('.add-room-card button[type=submit]:disabled');
  await ready('.add-room-card .room-photo-previews img');await ready('.add-room-card button[type=submit]:not(:disabled)');
  const roomPhoto=await evaluate(`(async()=>{const image=document.querySelector('.add-room-card .room-photo-previews img');await image.decode();URL.createObjectURL=window.__originalCreatePhotoUrl;return {size:window.__photoBlobSizes.get(image.src),width:image.naturalWidth,height:image.naturalHeight};})()`);
  assert(roomPhoto.size<=5*1024*1024&&roomPhoto.width<=2000&&roomPhoto.height<=2000);
  await check(`large room photo prepared ${width}x${height}`);
  await evaluate(`document.querySelector('.add-room-card .modal-close').click()`);await ready('body:not(:has(.add-room-card))');
  console.log(`PASS real photo ${result.original} -> ${result.prepared} bytes, bounded dimensions and profile upload ${width}x${height}`);
  return 2;
}
module.exports={response,run};

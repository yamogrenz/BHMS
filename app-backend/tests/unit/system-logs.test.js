const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express'), jwt = require('jsonwebtoken');
const factory = require('../../src/features/system/system-logs');
const previousSecret=process.env.JWT_SECRET;process.env.JWT_SECRET='system-log-test-secret';
let server,url,queries,rows,failAudit;
const entry={id:'auth:1',source:'auth',event_id:'1',tab:'security',category:'authentication',created_at:'2026-11-22T00:00:00.123456Z',actor_name:'Sample Admin',actor_reference:'public-account',action:'login_success',result:'success',record_reference:null,details:{}};
const db={query:async(sql,values)=>{queries.push({sql,values});if(sql.startsWith('INSERT')){if(failAudit)throw Error('audit failed');return {rows:[]};}return {rows:rows.map(row=>({total_entries:'28',...row}))};}};
before(async()=>{const app=express();app.use('/logs',factory(db));app.use((error,req,res,next)=>res.status(500).json({message:'Could not load logs.'}));server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));url=`http://127.0.0.1:${server.address().port}/logs`;});
after(async()=>{await new Promise(resolve=>server.close(resolve));if(previousSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previousSecret;});
beforeEach(()=>{queries=[];rows=[entry];failAudit=false;});
const headers=(role='admin')=>({Authorization:`Bearer ${jwt.sign({role,sub:31},process.env.JWT_SECRET)}`});
test('SQL binding: admin log search keeps names and literal wildcard characters in parameters', async () => {
  const statements = [];
  for (const [q, expected] of [["O'Brien", "O'Brien"], ['100%_paid', '100\\%\\_paid']]) {
    queries = [];
    const query = new URLSearchParams({ tab: 'security', category: 'authentication', result: 'success', q });
    const response = await fetch(url + '?' + query, { headers: headers() });
    assert.equal(response.status, 200);
    const list = queries[0];
    assert.match(list.sql, /ILIKE '%'\|\|\$6\|\|'%'/);
    assert.deepEqual(list.values.slice(0, 3), ['security', 'authentication', 'success']);
    assert.equal(list.values[5], expected);
    assert.ok(queries.every(item => !item.sql.includes(q)));
    statements.push(list.sql);
  }
  assert.equal(statements[0], statements[1]);
});

test('invalid group identifiers and non-security group requests are rejected',async()=>{
  for(const query of ['group=1','tab=security&group=0','tab=security&group=abc','tab=security&group=1&group=2','tab=security&group=9223372036854775808'])
    assert.equal((await fetch(url+'?'+query,{headers:headers()})).status,400);
  assert.equal(queries.length,0);
});
test('the session fingerprint survives token renewal and never leaves the server',async()=>{
  const sid='session-for-audit-check';
  for(const version of [1,2]){
    const token=jwt.sign({role:'admin',sub:31,sid,ver:version},process.env.JWT_SECRET);
    const response=await fetch(url+'?tab=security',{headers:{Authorization:'Bearer '+token}});
    const text=await response.text();
    assert.equal(response.status,200);
    assert(!text.includes(sid));assert(!text.includes(queries.at(-1).values[2]));
  }
  assert.deepEqual(queries[1].values,queries[3].values);
  assert.match(queries[1].values[2],/^[0-9a-f]{64}$/);
  assert(!JSON.stringify(queries).includes(sid));
});
test('denied requests record only verified actors, never request text',async()=>{
  const {EventEmitter}=require('node:events');
  const denied=factory.auditDenials(db);
  for(const statusCode of [401,403,200]){
    const res=Object.assign(new EventEmitter(),{statusCode});
    denied({sessionUser:statusCode===403?{id:44}:null,originalUrl:'/logs?secret'},res,()=>{});
    res.emit('finish');
  }
  assert.deepEqual(queries.map(q=>q.values.slice(0,2)),[[null,'log_access_denied'],[44,'log_access_denied']]);
  assert(!JSON.stringify(queries).includes('secret'));
});
test('requires authentication and rejects every non-admin role before reading',async()=>{assert.equal((await fetch(url)).status,401);for(const role of ['owner','tenant','guest']){assert.equal((await fetch(url,{headers:headers(role)})).status,403);assert.equal((await fetch(url+'/auth/1',{headers:headers(role)})).status,403);}assert.equal(queries.length,0);});
test('server applies date/category/result/search filters and prevents cache storage',async()=>{const res=await fetch(url+'?tab=security&category=authentication&result=failure&q=50%25&from=2026-11-01&to=2026-11-22',{headers:headers()});assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.match(queries[0].sql,/LIMIT 26/);assert.match(queries[0].sql,/Asia\/Manila/);assert.equal(queries[0].values[5],'50\\%');assert.deepEqual(queries[1].values,[31,'logs_viewed','security',null]);});
test('invalid filters/cursors/ranges are rejected without a query',async()=>{for(const query of ['tab=tenant','category=authentication','result=unknown','from=2026-02-30','from=2026-11-23&to=2026-11-22','from=2024-01-01&to=2026-11-22','cursor=broken','q='+ 'x'.repeat(81),'tab=security&tab=errors'])assert.equal((await fetch(url+'?'+query,{headers:headers()})).status,400,query);assert.equal(queries.length,0);});
test('cursor preserves submillisecond timestamps and deterministic source/id tie breakers',async()=>{rows=Array.from({length:26},(_,i)=>({...entry,event_id:String(i+1),id:'auth:'+(i+1)}));let res=await fetch(url,{headers:headers()});let body=await res.json();assert.equal(body.entries.length,25);assert.deepEqual(JSON.parse(Buffer.from(body.nextCursor,'base64url').toString()),[entry.created_at,'auth','25']);const cursor=body.nextCursor;queries=[];rows=[];res=await fetch(url+'?cursor='+cursor,{headers:headers()});body=await res.json();assert.equal(body.nextCursor,null);assert.deepEqual(queries[0].values.slice(6),[entry.created_at,'auth','25']);});
test('returns total pages for all filtered matches independently of the page cursor',async()=>{
 rows=[{...entry,total_entries:'375'}];
 const cursor=Buffer.from(JSON.stringify([entry.created_at,'auth','25'])).toString('base64url');
 const res=await fetch(url+'?tab=security&category=authentication&result=success&q=Sample&cursor='+cursor,{headers:headers()});
 const body=await res.json();assert.equal(res.status,200);assert.equal(body.totalEntries,375);assert.equal(body.totalPages,15);assert.equal(body.pageSize,25);assert.equal(body.entries[0].total_entries,undefined);
 const sql=queries[0].sql;assert.match(sql,/COUNT\(\*\) AS total_entries/);assert.match(sql,/LEFT JOIN LATERAL/);
 assert(!sql.slice(0,sql.indexOf('LEFT JOIN LATERAL')).includes('$7'));
 assert.deepEqual(queries[0].values.slice(0,3),['security','authentication','success']);
});
test('empty pages retain the filtered total and an empty filter has one empty page',async()=>{
 rows=[{id:null,total_entries:'50'}];let body=await(await fetch(url,{headers:headers()})).json();assert.deepEqual(body.entries,[]);assert.equal(body.totalPages,2);assert.equal(body.nextCursor,null);
 rows=[{id:null,total_entries:'0'}];body=await(await fetch(url,{headers:headers()})).json();assert.deepEqual(body.entries,[]);assert.equal(body.totalEntries,0);assert.equal(body.totalPages,1);
});
test('details are accessed by parameterized source/id and the access is audited',async()=>{const res=await fetch(url+'/auth/1',{headers:headers()});assert.equal(res.status,200);assert.deepEqual(queries[0].values,['auth','1']);assert.deepEqual(queries[1].values,[31,'log_details_viewed','security','auth:1']);});
test('invalid/missing detail references fail safely and write no successful-view audit',async()=>{assert.equal((await fetch(url+'/secrets/1',{headers:headers()})).status,400);rows=[];assert.equal((await fetch(url+'/auth/999',{headers:headers()})).status,404);assert(!queries.some(q=>q.sql.startsWith('INSERT')));});
test('log access is read only and audit storage failure withholds results',async()=>{for(const method of ['POST','PATCH','PUT','DELETE'])assert.equal((await fetch(url+'/auth/1',{method,headers:headers()})).status,404);failAudit=true;const response=await fetch(url,{headers:headers()});assert.equal(response.status,500);assert(!(await response.text()).includes(entry.actor_name));});

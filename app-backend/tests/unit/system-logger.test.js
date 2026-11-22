const {test}=require('node:test'),assert=require('node:assert/strict');
const {createLogger,cleanup}=require('../../src/shared/system-logger');
test('operational logging excludes credentials, raw errors, request bodies and query strings',async()=>{
  const lines=[],queries=[];const logger=createLogger({output:{error:line=>lines.push(line)},db:{query:async(...args)=>queries.push(args)}});
  await logger.error('request_failed',{requestId:'3c4c3e1c-9a7c-431c-af08-6127b2c24ed5',method:'POST',endpoint:'/api/auth/:id',status:500,durationMs:2.4,password:'SECRET',body:{otp:'SECRET'},error:Error('SECRET'),headers:{Authorization:'SECRET'}});
  assert.equal(lines.length,1);assert(!JSON.stringify({lines,queries}).includes('SECRET'));assert.equal(queries[0][1][3],'/api/auth/:id');assert.equal(queries[0][1][5],2);
  await logger.error('request_failed',{endpoint:'/api?token=SECRET',requestId:'SECRET',status:400});assert.equal(queries[1][1][1],null);assert.equal(queries[1][1][3],null);
  await logger.error('SECRET');assert.equal(lines.length,2);
});
test('error storage failure does not throw or recursively log and warnings are bounded',async()=>{
  const lines=[];const logger=createLogger({output:{error:line=>lines.push(JSON.parse(line))},db:{query:async()=>{throw Error('SECRET')}}});
  await logger.error('auth_mail_failed');await logger.error('auth_mail_failed');assert.equal(lines.filter(row=>row.event==='system_log_storage_unavailable').length,1);assert(!JSON.stringify(lines).includes('SECRET'));
});
test('DB writes are capped per minute while console preserves all failures',async()=>{
  let calls=0,time=0;const lines=[];const logger=createLogger({now:()=>time,output:{error:line=>lines.push(line)},db:{query:async()=>{calls++;}}});
  for(let i=0;i<65;i++)await logger.error('request_failed');assert.equal(calls,60);assert.equal(lines.length,65);time=60000;await logger.error('request_failed');assert.equal(calls,61);
});
test('only four background database writes may be pending',async()=>{
  const pending=[];const logger=createLogger({output:{error(){}},db:{query:()=>new Promise(resolve=>pending.push(resolve))}});
  const calls=Array.from({length:10},()=>logger.error('request_failed'));assert.equal(pending.length,4);pending.forEach(resolve=>resolve());await Promise.all(calls);
});
test('automatic cleanup has a 90 day boundary and never deletes business audit records',async()=>{
  const queries=[];await cleanup({query:async sql=>queries.push(sql)});assert.equal(queries.length,2);assert(queries.every(sql=>sql.includes("INTERVAL '90 days'")));assert(queries.every(sql=>/system_error_events|system_log_access_events/.test(sql)));
});

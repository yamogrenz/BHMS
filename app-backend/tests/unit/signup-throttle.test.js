const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { rateLimit } = require('../../src/features/invitations/invitation-mail');

function attempt(middleware, status = 201, ip = '127.0.0.1', finish = true) {
  const res = Object.assign(new EventEmitter(), {
    statusCode: status,
    writableFinished: false,
    headers: {},
    set(key, value) { this.headers[key] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  let allowed = false;
  const stack = Array.isArray(middleware) ? middleware : [middleware];
  const next = (i = 0) => i === stack.length
    ? (allowed = true)
    : stack[i]({ ip }, res, () => next(i + 1));
  next();
  if (finish) {
    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');
  }
  return { res, allowed };
}

test('failed validation and service failures do not consume registration slots', () => {
  const limit = rateLimit(1, 60000, { skipFailedRequests: true });
  for (const status of [400, 400, 409, 503]) assert(attempt(limit, status).allowed);
  assert(attempt(limit).allowed);
  const blocked = attempt(limit);
  assert(!blocked.allowed);
  assert.equal(blocked.res.statusCode, 429);
  assert.equal(blocked.res.body.retryAfter, Number(blocked.res.headers['Retry-After']));
});

test('registration slots reserve in-flight requests and release aborted requests once', () => {
  const limit = rateLimit(1, 60000, { skipFailedRequests: true });
  const first = attempt(limit, 201, '127.0.0.1', false);
  assert(first.allowed);
  assert(!attempt(limit).allowed);
  first.res.emit('close');
  first.res.emit('close');
  assert(attempt(limit).allowed);
  assert(!attempt(limit).allowed);
  assert(attempt(limit, 201, '192.0.2.1').allowed);
});


function persistentFixture(){
 process.env.JWT_SECRET='signup-throttle-test-only';
 const counts=new Map();const filename=require.resolve('../../src/config/database');
 require.cache[filename]={id:filename,filename,loaded:true,exports:{async query(sql,args){const n=(counts.get(args[0])||0)+1;counts.set(args[0],n);return {rows:[{count:n,retry:60}]};}}};
 delete require.cache[require.resolve('../../src/shared/auth-throttle')];
 return require('../../src/shared/auth-throttle').signupThrottle;
}
async function persistentAttempt(stack,ip='127.0.0.1'){
 let allowed=false;
 const res={set(){return this;},status(c){this.statusCode=c;return this;},json(b){this.body=b;return this;}};
 async function next(i=0){if(i===stack.length){allowed=true;return;}await stack[i]({ip},res,()=>next(i+1));}
 await next();return {allowed,res};
}
test('signup has a persistent shared IP budget and a separate budget for other clients',async()=>{
 const stack=persistentFixture();
 for(let i=0;i<30;i++)assert((await persistentAttempt(stack)).allowed);
 let result=await persistentAttempt(stack);assert.equal(result.res.statusCode,429);assert.equal(result.res.body.retryAfter,60);
 delete require.cache[require.resolve('../../src/shared/auth-throttle')];
 result=await persistentAttempt(require('../../src/shared/auth-throttle').signupThrottle);assert.equal(result.allowed,false);
 assert((await persistentAttempt(stack,'192.0.2.2')).allowed);
});

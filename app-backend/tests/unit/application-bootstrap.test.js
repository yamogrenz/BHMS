const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

// Loading the complete route graph must not reach a real database or read .env.
function replaceModule(specifier, exports) {
  const filename = require.resolve(specifier);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
replaceModule('../../src/config/environment', {});
replaceModule('../../src/config/database', {
  query() {
    throw new Error('Bootstrap must not query the application database');
  },
  connect() {
    throw new Error('Bootstrap must not connect to the application database');
  },
});
const originalListen = express.application.listen;
express.application.listen = () => {
  throw new Error('Importing app.js must not listen');
};
const app = require('../../src/app');
express.application.listen = originalListen;
app.listen = originalListen;

let server;
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('the exported app keeps private API mounts and the JSON 404 response', async () => {
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const route of ['users', 'bookings', 'leases', 'messages', 'images', 'payments', 'maintenance']) {
    const response = await fetch(`${origin}/api/${route}`);
    assert.equal(response.status, 401, route);
  }
  const missing = await fetch(`${origin}/api/not-a-route`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { message: 'Route not found.' });
});

test('removed checkout, merchant connection and provider webhooks cannot process payments',async()=>{const origin=`http://127.0.0.1:${server.address().port}`;for(const path of ['/api/payments/gateway/checkout','/api/payments/merchant-connection','/api/payments/webhooks/paymongo/7','/api/payments/webhooks/paymongo/platform']){const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(response.status,410);assert.match((await response.json()).message,/receipt/);}});

test('malformed discovery query values return 400 before reaching PostgreSQL', async () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const route of [
    '/api/rooms?boardingHouseId=abc',
    '/api/rooms?boardingHouseId=1abc',
    '/api/rooms?boardingHouseId=1&boardingHouseId=2',
    '/api/boarding-houses?minRate=abc',
    '/api/boarding-houses?minRate=20&maxRate=10',
    '/api/boarding-houses?maxRate=1&maxRate=2',
  ]) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 400, route);
    assert(!JSON.stringify(await response.json()).includes('SELECT'));
  }
});

test('server startup starts availability and owner-email workers only after the HTTP listener starts', () => {
  const calls = [];
  const database = {};
  let onListening;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/server.js'), 'utf8'), {
    process: { env: { PORT: '5012' },on(){} },
    console: { log() {} },
    require(specifier) {
      if (specifier === './config/environment') return {};
      if (specifier === './config/security-environment') return {validate(){}};
      if (specifier === './features/auth/auth-mail') return {start(db){assert.equal(db,database);calls.push(['auth-email']);}};
      if (specifier === './app')
        return {
          listen(port, callback) {
            calls.push(['listen', port]);
            onListening = callback;
          },
        };
      if (specifier === './config/database') return database;
      if (specifier === './shared/system-logger') return {configure(db){assert.equal(db,database);calls.push(['error-logging']);}};
      if(specifier==='./features/properties/permit-compliance')return {start(db){assert.equal(db,database);calls.push(['permits']);}};
      if (specifier === './features/bookings/reservation-payments') return {start(db){assert.equal(db,database);calls.push(['reservations']);}};
      if (specifier === './features/rooms/room-waitlist')
        return {
          startWaitlistWorker(db) {
            assert.equal(db, database);
            calls.push(['worker']);
          },
        };
      if (specifier === './features/auth/owner-onboarding') return {startOwnerMailWorker(db){assert.equal(db,database);calls.push(['owner-email']);}};
      throw new Error(`Unexpected dependency: ${specifier}`);
    },
  });
  assert.deepEqual(calls, [['listen', '5012']]);
  onListening();
  assert.deepEqual(calls, [['listen', '5012'], ['error-logging'], ['permits'], ['reservations'], ['worker'], ['auth-email'], ['owner-email']]);
});

test('a busy API port fails startup instead of announcing success and starting background workers', async () => {
  const calls = [];
  let onListening;
  const processStub = { env: { PORT: '5012' }, on() {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/server.js'), 'utf8'), {
    process: processStub,
    console: { log() { calls.push('success'); }, error(message) { calls.push(message); } },
    require(specifier) {
      if (specifier === './config/environment') return {};
      if (specifier === './config/security-environment') return { validate() {} };
      if (specifier === './app') return { listen(_port, callback) { onListening = callback; } };
      if (specifier === './config/database') return { async end() { calls.push('database closed'); } };
      throw new Error('No worker should load after a listen error: ' + specifier);
    },
  });
  onListening(Object.assign(new Error('Address already in use'), { code: 'EADDRINUSE' }));
  await Promise.resolve();
  assert.equal(processStub.exitCode, 1);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /port 5012 is already in use/);
  assert.equal(calls[1], 'database closed');
});

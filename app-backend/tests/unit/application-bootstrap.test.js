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

test('webhook requests reach signature validation as raw bytes before JSON parsing', async () => {
  // Exercise Express middleware order without contacting the payment provider.
  const layer = app.router.stack.find(
    (item) => item.route?.path === '/api/payments/webhooks/paymongo/:ownerId',
  );
  assert.ok(layer);
  const callback = layer.route.stack.at(-1);
  const original = callback.handle;
  const raw = '{ "event": "raw-body-check" }';
  callback.handle = (req, res) => {
    assert.ok(Buffer.isBuffer(req.body));
    assert.equal(req.body.toString(), raw);
    res.sendStatus(204);
  };
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/payments/webhooks/paymongo/7`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: raw,
      },
    );
    assert.equal(response.status, 204);
  } finally {
    callback.handle = original;
  }
});

test('server startup starts the availability worker only after the HTTP listener starts', () => {
  const calls = [];
  const database = {};
  let onListening;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/server.js'), 'utf8'), {
    process: { env: { PORT: '5012' } },
    console: { log() {} },
    require(specifier) {
      if (specifier === './app')
        return {
          listen(port, callback) {
            calls.push(['listen', port]);
            onListening = callback;
          },
        };
      if (specifier === './config/database') return database;
      if (specifier === './features/rooms/room-waitlist')
        return {
          startWaitlistWorker(db) {
            assert.equal(db, database);
            calls.push(['worker']);
          },
        };
      throw new Error(`Unexpected dependency: ${specifier}`);
    },
  });
  assert.deepEqual(calls, [['listen', '5012']]);
  onListening();
  assert.deepEqual(calls, [['listen', '5012'], ['worker']]);
});

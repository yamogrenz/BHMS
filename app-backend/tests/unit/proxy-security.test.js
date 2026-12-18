const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { trustedProxies } = require('../../src/config/trusted-proxies');

test('proxy trust accepts individual addresses and rejects blanket trust', () => {
  assert.equal(trustedProxies(''), 'loopback');
  for (const invalid of ['true', '1', '*', '0.0.0.0/0', '10.0.0.0/8', '::', '127.0.0.1,'])
    assert.throws(() => trustedProxies(invalid));
});
test('Express separates clients behind the selected proxy and ignores untrusted forwarded headers', () => {
  const app = express();
  app.set('trust proxy', trustedProxies('192.0.2.9,2001:db8::1'));
  function ip(remote, forwarded) {
    return Object.create(app.request, {
      socket: { value: { remoteAddress: remote } },
      headers: { value: { 'x-forwarded-for': forwarded } },
    }).ip;
  }
  assert.equal(ip('192.0.2.9', '198.51.100.1'), '198.51.100.1');
  assert.equal(ip('192.0.2.9', '198.51.100.2'), '198.51.100.2');
  assert.equal(ip('2001:db8::1', '192.0.2.7, 198.51.100.2'), '198.51.100.2');
  assert.equal(ip('192.0.2.10', '198.51.100.1'), '192.0.2.10');
});

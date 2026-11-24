// Real production frontend with local mock APIs; no real credentials or database.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { browserDriver, sleep } = require('./browser-driver.cjs');
const assets = path.resolve('../app-ui/dist/app-ui/browser');
const output = path.resolve('artifacts/auth-loading');
fs.mkdirSync(output, { recursive: true });
const app = express(); app.use(express.json());
let account, authenticated = false, challenge = false, loginDelay = 0, loginError = false;
let logoutFail = false, logoutDelay = 700, loginRequests = 0, logoutRequests = 0;
const response = () => ({ user: account, accessToken: 'local-browser-fixture' });
app.use('/api', (req, res) => {
  if (req.path === '/auth/session') return authenticated ? res.json(response()) : res.status(401).json({ message: 'Not signed in' });
  if (req.path === '/auth/me') return res.json({ user: account, permissions: [] });
  if (req.path === '/auth/login' || req.path === '/auth/mfa/verify') {
    loginRequests++;
    return setTimeout(() => {
      if (loginError) return res.status(401).json({ message: 'Invalid email or password.' });
      if (challenge && req.path === '/auth/login') return res.json({ mfaRequired: true, challenge: 'local-test-challenge' });
      authenticated = true; return res.json(response());
    }, loginDelay);
  }
  if (req.path === '/auth/logout' || req.path === '/auth/logout-all') {
    logoutRequests++;
    return setTimeout(() => {
      if (logoutFail) return res.status(503).json({ message: 'Temporarily unavailable' });
      authenticated = false; res.sendStatus(204);
    }, logoutDelay);
  }
  return res.json([]);
});
app.use(express.static(assets));
app.get('/{*path}', (_req, res) => res.sendFile(path.join(assets, 'index.html')));
(async () => {
  let server, driver; const checks = [];
  try {
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    driver = await browserDriver();
    const base = 'http://kalirent.test:' + server.address().port;
    const save = async name => fs.writeFileSync(path.join(output, name + '.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    async function signInForm() {
      authenticated = false;
      await driver.navigate(base + '/auth/login'); await driver.ready('input[name="email"]');
      await driver.fill('input[name="email"]', 'tenant@example.test');
      await driver.fill('input[name="password"]', 'local test passphrase');
    }
    for (const width of [1440, 390]) {
      await driver.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 850 });
      account = { id: 1, role: 'tenant', full_name: 'Test Tenant', email: 'tenant@example.test', is_active: true, email_verified_at: new Date().toISOString() };
      challenge = false; loginError = true; loginDelay = 900;
      await signInForm(); const before = loginRequests;
      await driver.evaluate('document.querySelector("app-login .primary").click();document.querySelector("app-login .primary").click()');
      await sleep(240);
      assert.equal(loginRequests, before + 1, 'Duplicate clicks send only one request');
      assert(await driver.evaluate('document.querySelector("app-login .primary").disabled && [...document.querySelectorAll("app-login input")].every(x=>x.readOnly)'));
      await driver.ready('app-login .primary .signin-spinner');
      assert(await driver.evaluate('getComputedStyle(document.querySelector("app-login .primary")).color === "rgb(255, 255, 255)"'), 'Busy button keeps readable white text');
      assert(await driver.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'No horizontal overflow');
      await save(width + '-signin-loading');
      await driver.ready('app-login [role="alert"]');
      assert(await driver.evaluate('!document.querySelector("app-login .primary").disabled && !document.querySelector("app-login .signin-spinner")'));
      checks.push(width + ': delayed inline spinner, input lock, duplicate prevention and error retry');
      loginError = false; challenge = true; loginDelay = 0;
      await driver.click('app-login .primary'); await driver.ready('input[name="code"]');
      assert.equal(await driver.evaluate('location.pathname'), '/auth/login', 'MFA must precede dashboard');
      await driver.fill('input[name="code"]', '123456'); await driver.click('app-login .primary');
      await driver.ready('.toolbar-profile');
      checks.push(width + ': MFA completes before authenticated navigation');

      logoutFail = true; logoutDelay = 900; const beforeOut = logoutRequests;
      await driver.click('.toolbar-profile'); await driver.click('.toolbar-signout');
      await driver.ready('.action-confirm');
      assert.equal(logoutRequests, beforeOut, 'Confirmation must precede logout');
      await driver.click('.action-confirm'); await driver.ready('.signout-surface[open]');
      assert(await driver.evaluate(`(()=>{const d=document.querySelector('.signout-surface'),r=d.getBoundingClientRect();return d.matches(':modal') && getComputedStyle(d).backgroundColor==='rgb(243, 248, 246)' && r.width>=innerWidth && r.height>=innerHeight})()`), 'Opaque full-viewport modal');
      await driver.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await driver.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
      assert(await driver.evaluate('!!document.querySelector(".signout-surface[open]")'), 'Escape cannot expose dashboard');
      await save(width + '-signout-loading');
      await driver.ready('.signout-surface [role="alert"]');
      assert(await driver.evaluate('document.querySelector(".signout-surface").textContent.includes("Sign-out interrupted")'), 'Server failure is not success');
      await save(width + '-signout-retry');
      logoutFail = false;
      await driver.click('.signout-actions .primary');
      await driver.ready('app-home');
      assert.equal(await driver.evaluate('!!document.querySelector(".signout-surface")'), false);
      checks.push(width + ': confirmation, opaque modal, Escape protection, failure and successful retry');
    }
    // Every dashboard uses the same global sign-out surface, including manager accounts.
    for (const role of ['owner', 'admin']) {
      account = { id: 2, role, full_name: 'Test ' + role, email: role + '@example.test', is_active: true, email_verified_at: new Date().toISOString(), owner_verification_status: 'approved' };
      authenticated = true;
      await driver.navigate(base + '/dashboard?tab=support'); await driver.ready('.toolbar-profile');
      await driver.click('.toolbar-profile'); await driver.click('.toolbar-signout'); await driver.click('.action-confirm');
      await driver.ready('.signout-surface[open]'); await driver.ready('app-home');
      checks.push(role + ': shared sign-out surface and successful navigation');
    }
    // Reduced-motion mode keeps a static loading indicator.
    await driver.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await signInForm(); challenge = false; loginError = true; loginDelay = 700;
    await driver.click('app-login .primary'); await driver.ready('.signin-spinner');
    assert.equal(await driver.evaluate('getComputedStyle(document.querySelector(".signin-spinner")).animationName'), 'none');
    await driver.ready('app-login [role="alert"]');
    checks.push('Reduced motion: static loading indicator');
    assert.deepEqual(driver.errors, []);
    console.log(JSON.stringify({ passed: true, checks, screenshots: output }, null, 2));
  } finally {
    if (driver) await driver.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

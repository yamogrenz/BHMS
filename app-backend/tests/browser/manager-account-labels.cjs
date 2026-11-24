// Production UI against mock APIs. No real accounts, database or email.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { browserDriver } = require('./browser-driver.cjs');
const stamp = new Date().toISOString();
const admin = { id: 1, public_id: '00000000-0000-4000-8000-000000000001', role: 'admin', full_name: 'Test Administrator', email: 'admin@example.test', is_active: true, email_verified_at: stamp };
const manager = { ...admin, id: 2, public_id: '00000000-0000-4000-8000-000000000002', role: 'owner', account_type: 'manager', full_name: 'Invited Manager', email: 'manager@example.test', owner_verification_status: 'approved', owner_application_status: 'approved', business_documents: [], application_documents: [] };
const owner = { ...manager, id: 3, public_id: '00000000-0000-4000-8000-000000000003', account_type: 'owner', full_name: 'Property Owner', email: 'owner@example.test' };
const accounts = [admin, manager, owner];
const app = express(), assets = path.resolve('../app-ui/dist/app-ui/browser');
const output = path.resolve('artifacts/manager-account-labels');
fs.mkdirSync(output, { recursive: true });
app.use('/api', (req, res) => {
  if (req.path === '/auth/session') return res.json({ user: admin, accessToken: 'browser-fixture' });
  if (req.path === '/auth/me') return res.json({ user: admin, permissions: [] });
  if (req.path === '/users') return res.json(accounts);
  if (req.path.startsWith('/users/')) return res.json(accounts.find(a => a.public_id === req.path.split('/').pop()) || manager);
  return res.json([]);
});
app.use(express.static(assets));
app.get('/{*path}', (_req, res) => res.sendFile(path.join(assets, 'index.html')));
(async () => {
  let server, driver;
  const checks = [];
  try {
    server = await new Promise(resolve => { const service = app.listen(0, '127.0.0.1', () => resolve(service)); });
    driver = await browserDriver();
    for (const width of [1440, 390]) {
      await driver.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 850 });
      await driver.navigate('http://kalirent.test:' + server.address().port + '/dashboard?tab=users');
      const record = width > 850 ? '.users-desktop-table tr[data-role="manager"]' : '.users-mobile-card[data-role="manager"]';
      await driver.ready(record + ' .role-pill');
      assert.equal(await driver.evaluate(`document.querySelector('${record} .role-pill').textContent.trim()`), 'Manager');
      assert.equal(await driver.evaluate(`getComputedStyle(document.querySelector('${record} .role-pill')).backgroundColor`), 'rgb(231, 239, 255)');
      assert(await driver.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Page fits viewport');
      await driver.click(width > 850 ? record : record + ' .users-mobile-identity');
      await driver.ready('.account-review[data-role="manager"]');
      assert.equal(await driver.evaluate('document.querySelector(".account-details-badges .role-pill").textContent.trim()'), 'Manager');
      assert(await driver.evaluate('(()=>{const r=document.querySelector(".account-review").getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight+1;})()'), 'Details fit viewport');
      const screenshot = await driver.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(output, width + '-manager-details.png'), Buffer.from(screenshot.data, 'base64'));
      await driver.click('.account-details-close');
      checks.push(width + ': distinct Manager badge and responsive account details');
    }
    assert.deepEqual(driver.errors, []);
    console.log(JSON.stringify({ passed: true, checks }, null, 2));
  } finally {
    if (driver) await driver.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

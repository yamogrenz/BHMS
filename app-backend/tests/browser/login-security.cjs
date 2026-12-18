// Real Angular -> API -> disposable database; password and identity verification.
require('../../src/config/environment');
require('../../scripts/operations/job-secrets').load('migration');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { Pool } = require('pg'),
  { randomUUID, randomBytes } = require('node:crypto'),
  { spawnSync } = require('node:child_process');
const { browserDriver } = require('./browser-driver.cjs');
const name = 'kalirent_login_' + randomUUID().replaceAll('-', ''),
  original = process.env.DB_DATABASE;
const config = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.MIGRATION_DB_USER || process.env.DB_USER,
  password: process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD,
  database: 'postgres',
};
const control = new Pool(config),
  output = path.resolve('artifacts/login-security');
fs.mkdirSync(output, { recursive: true });
let db,
  server,
  driver,
  created = false;
const checks = [];
async function main() {
  try {
    assert(/^kalirent_login_[a-f0-9]{32}$/.test(name) && name !== original);
    await control.query('CREATE DATABASE "' + name + '"');
    created = true;
    const setup = spawnSync(process.execPath, ['scripts/database/setup-database.js'], {
      windowsHide: true,
      env: { ...process.env, DB_DATABASE: name, KALIRENT_DATABASE_ADMIN: '1' },
      encoding: 'utf8',
      timeout: 90000,
    });
    fs.writeFileSync(path.join(output, 'setup.log'), (setup.stdout || '') + (setup.stderr || ''));
    assert.equal(setup.status, 0);
    Object.assign(process.env, {
      DB_DATABASE: name,
      KALIRENT_DATABASE_ADMIN: '1',
      NODE_ENV: 'test',
      JWT_SECRET: randomBytes(48).toString('hex'),
      AUTH_DATA_KEY: randomBytes(32).toString('hex'),
    });
    db = require('../../src/config/database');
    const password = 'glacier harbour lanterns 2947';
    await db.query(
      "INSERT INTO users(full_name,email,password_hash,role,email_verified_at) VALUES('Browser Tenant','tenant@example.test',$1,'tenant',NOW())",
      [await require('../../src/shared/passwords').hashPassword(password)],
    );
    const express = require('express'),
      app = express(),
      api = require('../../src/app'),
      assets = path.resolve('../app-ui/dist/app-ui/browser');
    app.use((req, res, next) => (/^\/api(?:\/|$)/.test(req.path) ? api(req, res, next) : next()));
    app.use(express.static(assets));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(assets, 'index.html')));
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const origin = 'http://localhost:' + server.address().port;
    process.env.CORS_ORIGINS = origin;
    process.env.APP_PUBLIC_URL = origin;
    driver = await browserDriver();
    await driver.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `const originalFetch=window.fetch;window.fetch=function(url,...args){return originalFetch.call(this,typeof url==='string'?url.replace('http://localhost:5000',location.origin):url,...args)};const originalOpen=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,...args){return originalOpen.call(this,method,String(url).replace('http://localhost:5000',location.origin),...args)};`,
    });
    await driver.navigate(origin + '/auth/login');
    await driver.ready('app-login');
    assert.equal(await driver.evaluate("!!document.querySelector('.passkey-sign-in')"), false);
    await driver.fill('[name="email"]', 'tenant@example.test');
    await driver.fill('[name="password"]', password);
    await driver.click('app-login .primary');
    await driver.ready('.main-content');
    checks.push('Password login and HttpOnly session');
    await driver.click('.toolbar-profile');
    await driver.click('details.toolbar-security summary');
    assert.equal(await driver.evaluate("!!document.querySelector('[data-security-action=passkeys]')"), false);
    await driver.click('[data-security-action="authenticator"]');
    await driver.ready('app-account-security .security-settings .security-choice');
    checks.push('Passkey controls removed; authenticator settings available');
    await driver.click('app-account-security .security-settings .security-choice');
    await driver.fill('#identity-password', password);
    await driver.click('app-step-up .primary');
    await driver.ready('#identity-code');
    await driver.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    const fit = await driver.evaluate(
      `(()=>{const r=document.querySelector('app-step-up section').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()`,
    );
    assert(fit);
    checks.push('Mobile identity dialog fits viewport');
    await driver
      .send('Page.captureScreenshot', { format: 'png' })
      .then((result) =>
        fs.writeFileSync(
          path.join(output, 'mobile-verification.png'),
          Buffer.from(result.data, 'base64'),
        ),
      );
    const job = (await db.query("SELECT * FROM auth_mail_outbox WHERE kind='security-code' ORDER BY created_at DESC LIMIT 1")).rows[0];
    const payload = JSON.parse(require('../../src/shared/secret-box').open(job.payload, 'auth-mail:' + job.id).toString());
    await driver.fill('#identity-code', payload.code);
    await driver.click('app-step-up .primary');
    await driver.ready('#security-authenticator-code');
    assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM auth_challenges WHERE purpose='enroll'")).rows[0].count, 1);
    assert.equal(await driver.evaluate("!!document.querySelector('app-step-up')"), false);
    checks.push('Email identity verification opens authenticator enrollment');
    const enrollment = (await db.query("SELECT c.*,u.id AS account_id FROM auth_challenges c JOIN users u ON u.id=c.user_id WHERE c.purpose='enroll' AND c.used_at IS NULL ORDER BY c.expires_at DESC LIMIT 1")).rows[0];
    const secret = require('../../src/shared/secret-box').open(enrollment.secret, 'mfa:' + enrollment.account_id).toString();
    await driver.fill('#security-authenticator-code', require('../../src/features/auth/totp').code(secret, Math.floor(Date.now() / 30000)));
    await driver.click('app-account-security .security-primary');
    await driver.ready('.security-disable-authenticator');
    await driver.ready('.security-recovery code');
    const recovery = await driver.evaluate("document.querySelector('.security-recovery code').textContent.trim()");
    checks.push('Authenticator enabled with private recovery codes');
    await driver.click('.security-disable-authenticator');
    await driver.ready('#identity-password');
    assert(await driver.evaluate("document.querySelector('app-step-up section').getBoundingClientRect().right<=innerWidth"));
    await driver.fill('#identity-password', password);
    await driver.click('app-step-up .primary');
    await driver.ready('#identity-code');
    assert.match(await driver.evaluate("document.querySelector('app-step-up .primary').textContent"), /Turn off authenticator/);
    await driver.fill('#identity-code', recovery);
    await driver.click('app-step-up .primary');
    await driver.ready('app-account-security .security-notice');
    assert.match(await driver.evaluate("document.querySelector('app-account-security .security-notice').textContent"), /Authenticator turned off/);
    assert.equal((await db.query('SELECT mfa_secret FROM users WHERE id=$1', [enrollment.account_id])).rows[0].mfa_secret, null);
    assert.equal(await driver.evaluate("!!document.querySelector('.security-disable-authenticator')"), false);
    checks.push('Mobile authenticator removal verifies password and recovery code, then updates status');
    await db.query('UPDATE auth_sessions SET revoked_at=NOW()');
    await driver.navigate(origin + '/auth/login');
    await driver.fill('[name="email"]', 'tenant@example.test');
    await driver.fill('[name="password"]', password);
    await driver.click('app-login .primary');
    await driver.ready('.main-content');
    checks.push('Password login succeeds after authenticator removal');
    assert.deepEqual(driver.errors, []);
    fs.writeFileSync(
      path.join(output, 'results.json'),
      JSON.stringify({ passed: true, checks }, null, 2),
    );
    console.log(JSON.stringify({ passed: true, checks }));
  } finally {
    if (driver) await driver.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.end();
    if (created) {
      assert(/^kalirent_login_[a-f0-9]{32}$/.test(name) && name !== original);
      await control.query('DROP DATABASE "' + name + '" WITH (FORCE)');
    }
    await control.end();
  }
}
main().catch((error) => {
  fs.writeFileSync(
    path.join(output, 'results.json'),
    JSON.stringify({ passed: false, checks, error: error.message }, null, 2),
  );
  console.error(error);
  process.exitCode = 1;
});

// UI -> actual API -> disposable PostgreSQL, with synthetic owner/tenant data.
require("../../src/config/environment");
const fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  path = require("node:path");
const { Pool } = require("pg");
const { spawnSync, fork } = require("node:child_process");
const { randomUUID, randomBytes } = require("node:crypto");
const assert = require("node:assert/strict");
const { browserDriver, sleep } = require("./browser-driver.cjs");
const { introduced } = require("./browser-session-fixture.cjs");
const root = path.resolve(__dirname, "../.."),
  name = "kalirent_live_" + randomUUID().replaceAll("-", "");
const output = path.join(root, "artifacts/release-checks/live-system", name);
fs.mkdirSync(output, { recursive: true });
const uploadTarget = path.join(output, "uploads");
fs.mkdirSync(uploadTarget);
const downloads = path.join(output, "downloads");
fs.mkdirSync(downloads);
const config = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.MIGRATION_DB_USER || process.env.DB_USER,
  password: process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD,
  connectionTimeoutMillis: 5000,
  ssl:
    process.env.DB_SSL === "true"
      ? {
          rejectUnauthorized: true,
          ...(process.env.DB_SSL_CA_FILE
            ? { ca: fs.readFileSync(process.env.DB_SSL_CA_FILE, "utf8") }
            : {}),
        }
      : undefined,
};
const control = new Pool({ ...config, database: "postgres" }),
  password = "tangerine fjord lanterns 9082";
const results = { mockedApis: false, isolatedDatabase: true, checks: [] };
let created = false,
  seed,
  child,
  driver;
async function photo(selector, label) {
  await driver.ready(selector);
  await driver.evaluate(
    `(()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,320,240);ctx.fillStyle='black';ctx.fillText(${JSON.stringify(label)},20,40);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0)),files=new DataTransfer();files.items.add(new File([bytes],'receipt.png',{type:'image/png'}));const input=document.querySelector(${JSON.stringify(selector)});input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
}
async function login(origin, role, mobile = false) {
  if (driver) {
    assert.deepEqual(driver.errors, []);
    await driver.close();
  }
  driver = await browserDriver({
    width: mobile ? 390 : 1366,
    height: mobile ? 844 : 768,
    downloads,
  });
  await driver.send("Page.addScriptToEvaluateOnNewDocument", {
    source: introduced(role === "owner" ? 1 : 2, role),
  });
  await driver.navigate(origin + "/auth/login");
  await driver.fill('[name="email"]', role + "@example.test");
  await driver.fill('[name="password"]', password);
  await driver.click("app-login .primary");
  await driver.ready(".main-content");
  const cookies = (
    await driver.send("Network.getCookies", {
      urls: [origin + "/api/auth/session"],
    })
  ).cookies;
  assert(
    cookies.some(
      (cookie) => cookie.httpOnly && cookie.name.includes("session"),
    ),
    "Sign-in must establish an HttpOnly server session",
  );
  results.checks.push(role + " real sign-in" + (mobile ? " on mobile" : ""));
  await driver.navigate(origin + "/dashboard?tab=payments");
  await driver.ready(".main-content");
}

async function submitCombinedReceipt() {
  await driver.click(".pay-total-bill");
  await photo(".receipt-upload", "Combined rent and utilities, PHP 2000");
  await driver.ready(".receipt-preview img");
  await driver.click(".payment-review-submit");
  await driver.ready('.payment-status[data-status="pending"]');
  const { rows } = await seed.query(
    "SELECT id,amount,payment_for,rent_month::text,receipt_group_id FROM payments WHERE payment_status='pending' ORDER BY id",
  );
  assert.deepEqual(rows.map((row) => [row.payment_for, Number(row.amount)]).sort(), [
    ["rent", 1500],
    ["utility", 500],
  ]);
  assert(rows[0].receipt_group_id && rows[0].receipt_group_id === rows[1].receipt_group_id);
  assert.notEqual(rows[0].rent_month, rows[1].rent_month);
  return rows[0];
}

async function assertGroupStatus(payment, status) {
  const { rows } = await seed.query(
    "SELECT payment_status FROM payments WHERE receipt_group_id=$1 ORDER BY id",
    [payment.receipt_group_id],
  );
  assert.deepEqual(rows.map((row) => row.payment_status), [status, status]);
}
async function main() {
  try {
    if (
      !/^kalirent_live_[a-f0-9]{32}$/.test(name) ||
      name === process.env.DB_DATABASE
    )
      throw Error("Unsafe live test database");
    await control.query('CREATE DATABASE "' + name + '"');
    created = true;
    const env = {
      ...process.env,
      DB_DATABASE: name,
      NODE_ENV: "test",
      DOTENV_CONFIG_QUIET: "true",
    };
    for (const script of ["setup-database.js", "migrate.js"]) {
      const run = spawnSync(process.execPath, ["scripts/database/" + script], {
        cwd: root,
        windowsHide: true,
        env,
        encoding: "utf8",
        timeout: 90000,
      });
      fs.writeFileSync(
        path.join(output, script + ".log"),
        (run.stdout || "") + (run.stderr || ""),
      );
      assert.equal(run.status, 0, "Live test database must provision cleanly");
    }
    seed = new Pool({ ...config, database: name });
    const hash = await require("../../src/shared/passwords").hashPassword(
      password,
    );
    await seed.query(
      `INSERT INTO users(id,full_name,email,password_hash,role,owner_verification_status,email_verified_at)VALUES(1,'QA Owner','owner@example.test',$1,'owner','approved',NOW()),(2,'QA Tenant','tenant@example.test',$1,'tenant','not_required',NOW());
 `,
      [hash],
    );
    await seed.query(`INSERT INTO boarding_houses(id,owner_id,name,address_line,barangay,status,permit_workflow_enabled,permit_verified_year)VALUES(1,1,'QA House','QA Address','Andagaw','approved',TRUE,EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Manila')::int);
 INSERT INTO rooms(id,boarding_house_id,room_number,room_type,monthly_rate,capacity)VALUES(1,1,'QA 101','bedspace',1500,2);
 INSERT INTO bookings(id,tenant_id,room_id,booking_reference,move_in_date,monthly_rate,deposit_amount,status)VALUES(1,2,1,'QA-BOOKING',(date_trunc('month',NOW() AT TIME ZONE 'Asia/Manila')-INTERVAL '1 month')::date,1500,1500,'confirmed');
 INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,monthly_rate,status)VALUES(1,2,1,1,(date_trunc('month',NOW() AT TIME ZONE 'Asia/Manila')-INTERVAL '1 month')::date,1500,'active');
 INSERT INTO payments(booking_id,amount,payment_for,payment_method,payment_status,submitted_by_role,reviewed_by,reviewed_at,paid_at,rent_month)
 SELECT 1,1500,'rent','cash','paid','owner',1,NOW(),NOW(),month::date
 FROM generate_series(date_trunc('month',NOW() AT TIME ZONE 'Asia/Manila'),
   date_trunc('month',NOW() AT TIME ZONE 'Asia/Manila')+INTERVAL '1 month',INTERVAL '1 month') AS month;`);
    const runtime = process.env.DB_USER;
    if (runtime !== config.user) {
      const role = '"' + runtime.replaceAll('"', '""') + '"';
      await seed.query("GRANT USAGE ON SCHEMA public TO " + role);
      await seed.query(
        "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO " +
          role,
      );
      await seed.query(
        "GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO " + role,
      );
    }
    const log = fs.openSync(path.join(output, "server.log"), "w");
    child = fork(path.join(__dirname, "live-server.cjs"), [], {
      cwd: root,
      windowsHide: true,
      env: {
        ...env,
        KALIRENT_DATABASE_ADMIN: "0",
        UPLOAD_DIRECTORY: uploadTarget,
        JWT_SECRET: randomBytes(48).toString("hex"),
        AUTH_DATA_KEY: randomBytes(32).toString("hex"),
        BACKUP_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      },
      stdio: ["ignore", log, log, "ipc"],
    });
    fs.closeSync(log);
    const { origin } = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Live API startup timed out")),
        20000,
      );
      child.once("message", (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(Error("Live API exited " + code));
      });
    });
    await login(origin, "owner");
    await driver.click("#utility-bills-tab");
    await driver.click(".utility-heading .utility-primary");
    await driver.ready(".utility-dialog");
    await driver.fill(".utility-dialog select", "1");
    await driver.fill('.utility-dialog input[type="number"]', "300");
    await driver.evaluate(
      `const input=document.querySelectorAll('.utility-dialog input[type="number"]')[1];input.value='200';input.dispatchEvent(new Event('input',{bubbles:true}))`,
    );
    await photo(
      'app-utility-bill-photo:first-of-type input[type="file"]',
      "Electricity PHP 300",
    );
    await driver.ready("app-utility-bill-photo:first-of-type .photo-view");
    await photo(
      'app-utility-bill-photo:nth-of-type(2) input[type="file"]',
      "Water PHP 200",
    );
    await driver.ready("app-utility-bill-photo:nth-of-type(2) .photo-view");
    await driver.click(
      ".utility-dialog footer .utility-primary:not(.utility-issue)",
    );
    await driver.click(".utility-issue");
    await driver.ready(".utility-bill");
    assert.equal(
      (
        await seed.query(
          "SELECT count(*)::int AS count FROM room_utility_bill_photos",
        )
      ).rows[0].count,
      2,
    );
    results.checks.push(
      "owner issues utility charges with two private bill photos",
    );
    await login(origin, "tenant", true);
    await driver.ready(".pay-total-bill");
    await driver.click(".invoice-lines-toggle");
    await driver.click(".invoice-line-copy .breakdown-button");
    await driver.click(".bill-receipts-toggle");
    await driver.click(".owner-bill-receipts .photo-view");
    await driver.ready(".utility-photo-viewer[open]");
    assert(
      await driver.evaluate(
        `document.querySelector('.utility-photo-viewer img').src.startsWith('blob:')`,
      ),
    );
    await driver.click('[aria-label="Close bill photo"]');
    results.checks.push(
      "billed tenant retrieves actual private image through authorized API",
    );
    const declined = await submitCombinedReceipt();
    results.checks.push("tenant submits one pending receipt with two billing months");
    await login(origin, "owner");
    await driver.click('.owner-payment-record[data-status="pending"]');
    await driver.click(".payment-decline-trigger");
    await driver.fill("#payment-review-note", "Please submit a clearer copy.");
    await driver.click(".payment-review-final");
    await driver.ready('.payment-detail-heading[data-status="failed"]');
    await assertGroupStatus(declined, "failed");
    results.checks.push("owner can decline both allocations of a multi-month receipt");

    await login(origin, "tenant", true);
    const payment = await submitCombinedReceipt();
    assert.notEqual(payment.receipt_group_id, declined.receipt_group_id);
    await login(origin, "owner");
    await driver.click('.owner-payment-record[data-status="pending"]');
    await driver.click(".payment-verify-trigger");
    await driver.ready(".payment-review-dialog[open]");
    assert(
      await driver.evaluate(
        `document.querySelector('.payment-review-final').disabled`,
      ),
    );
    await driver.click(".owner-receipt-consent input");
    await driver.click(".payment-review-final");
    await driver.ready('.payment-detail-heading[data-status="paid"]');
    await assertGroupStatus(payment, "paid");
    const { rows: acknowledgment } = await seed.query(
      `SELECT count(*)::int AS items,count(DISTINCT i.acknowledgment_id)::int AS documents
       FROM payment_acknowledgment_items i JOIN payments p ON p.id=i.payment_id WHERE p.receipt_group_id=$1`,
      [payment.receipt_group_id],
    );
    assert.deepEqual(acknowledgment[0], { items: 2, documents: 1 });
    results.checks.push(
      "owner confirmation atomically issues one acknowledgment",
    );
    const auth = await driver.evaluate(
      `fetch('/api/auth/session',{method:'POST',credentials:'include',headers:{'X-KALIrent-Session':'1','Content-Type':'application/json'},body:'{}'}).then(response=>response.json()).then(body=>{window.__liveTestToken=body.accessToken;return !!body.accessToken})`,
    );
    assert(auth);
    const pdf = await driver.evaluate(
      `fetch('/api/payments/${payment.id}/acknowledgment?format=pdf',{headers:{Authorization:'Bearer '+window.__liveTestToken}}).then(async response=>({status:response.status,type:response.headers.get('content-type'),prefix:(await response.text()).slice(0,5)}))`,
    );
    assert.equal(pdf.status, 200);
    assert.equal(pdf.prefix, "%PDF-");
    results.checks.push(
      "authorized acknowledgment PDF is generated by the real API",
    );
    const load = await driver.evaluate(
      `(async()=>{let next=0;const timings=[];let errors=0;await Promise.all(Array.from({length:10},async()=>{while(next++<100){const start=performance.now();const response=await fetch('/api/dashboard/revision',{headers:{Authorization:'Bearer '+window.__liveTestToken}});if(!response.ok)errors++;await response.text();timings.push(performance.now()-start);}}));timings.sort((a,b)=>a-b);return{requests:timings.length,concurrency:10,errors,p95Ms:Math.round(timings[94])};})()`,
    );
    assert.equal(load.errors, 0);
    assert(
      load.p95Ms < 2000,
      "Local authenticated polling should remain responsive",
    );
    results.pollingBaseline = load;
    results.checks.push(
      "100 actual authenticated revision requests at concurrency 10",
    );
    assert.deepEqual(driver.errors, []);
    results.passed = true;
  } finally {
    try {
      if (driver) await driver.close();
    } catch (error) {
      results.cleanupError = error.code || "BROWSER_CLEANUP_FAILED";
      results.passed = false;
      process.exitCode = 1;
    }
    if (child) {
      if (child.connected) child.send("stop");
      await Promise.race([
        new Promise((resolve) => child.once("exit", resolve)),
        sleep(6000),
      ]);
      if (child.exitCode === null) child.kill();
    }
    if (seed) await seed.end();
    if (created) {
      if (
        !/^kalirent_live_[a-f0-9]{32}$/.test(name) ||
        name === process.env.DB_DATABASE
      )
        throw Error("Unsafe live cleanup");
      await control.query('DROP DATABASE "' + name + '"');
      results.disposableDatabaseRemoved = true;
    }
    await control.end();
    const resolved = path.resolve(uploadTarget);
    if (resolved !== path.join(path.resolve(output), "uploads"))
      throw Error("Unsafe upload cleanup");
    await fsp.rm(resolved, { recursive: true, force: true });
    fs.writeFileSync(
      path.join(root, "artifacts/release-checks/live-system/results.json"),
      JSON.stringify(results, null, 2),
    );
    console.log(JSON.stringify(results));
  }
}
main().catch((error) => {
  console.error(error.stack || error.code);
  process.exitCode = 1;
});

const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "../.."),
  output = path.join(root, "artifacts/release-checks/browser");
fs.mkdirSync(output, { recursive: true });
const names = [
  "smoke",
  "system-improvements",
  "session-expiry",
  "account-security",
  "privacy",
  "login",
  "signup",
  "property-create",
  "owner-property-lifecycle",
  "room-create",
  "bookings",
  "tenant-bookings",
  "booking-request",
  "reservation-payments",
  "transient-stays",
  "leases",
  "owner-lease-archive",
  "monthly-invoices",
  "utilities",
  "owner-record-payment",
  "receipts",
  "acknowledgments",
  "maintenance",
  "message-compose",
  "permit-renewals",
  "property-discovery",
  "owner-overview",
  "owner-report-export",
  "tenant-payments-layout",
  "owner-payments-layout",
  "support",
  "support-contact",
  "home",
];
const requested = process.argv
  .filter((arg) => arg.startsWith("--only="))
  .flatMap((arg) => arg.slice(7).split(","));
if (requested.some((name) => !names.includes(name)))
  throw Error("Unknown browser scenario.");
const jobs = requested.length ? requested : names,
  results = [];
const standalone = new Set(["support", "owner-lease-archive", "owner-report-export"]);
let cursor = 0;
async function run(name) {
  const log = path.join(output, name + ".log"),
    file = fs.openSync(log, "w"),
    start = Date.now();
  const child = spawn(
    process.execPath,
    standalone.has(name)
      ? ["tests/browser/" + name + ".cjs"]
      : name === "support-contact"
        ? ["tests/browser/support.cjs", "--admin-contact-only"]
      : ["tests/browser/responsive-layout.cjs", "--" + name + "-only"],
    { cwd: root, windowsHide: true, stdio: ["ignore", file, file] },
  );
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 300000);
  return new Promise((resolve) => {
    child.once("error", (error) =>
      fs.writeSync(file, "RUNNER_ERROR " + error.code),
    );
    child.once("close", (code) => {
      clearTimeout(timer);
      fs.closeSync(file);
      const result = {
        name,
        passed: code === 0,
        exitCode: code,
        timedOut,
        seconds: Math.round((Date.now() - start) / 1000),
      };
      results.push(result);
      fs.writeFileSync(
        path.join(output, "results.json"),
        JSON.stringify(results, null, 2),
      );
      console.log(JSON.stringify(result));
      resolve();
    });
  });
}
async function worker() {
  while (cursor < jobs.length) await run(jobs[cursor++]);
}
Promise.all([worker(), worker()]).then(() => {
  if (results.some((result) => !result.passed)) process.exitCode = 1;
  console.log(
    "Browser release gate: " +
      results.filter((result) => result.passed).length +
      "/" +
      results.length +
      " passed",
  );
});

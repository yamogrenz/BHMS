// Integration fixtures need CREATE SCHEMA. Never grant that to the runtime role
// or run fixtures against the configured application database.
require("../../src/config/environment");
require('../operations/job-secrets').load('migration');
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const root = path.resolve(__dirname, "../..");
const target = "kalirent_integration_" + randomUUID().replaceAll("-", "");
const output = path.join(root, "artifacts/release-checks/integration");
fs.mkdirSync(output, { recursive: true });
const config = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.MIGRATION_DB_USER || process.env.DB_USER,
  password: process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD,
  database: "postgres",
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
const control = new Pool(config),
  result = { isolatedDatabase: true, passed: false };
const safe = () =>
  /^kalirent_integration_[a-f0-9]{32}$/.test(target) &&
  target !== process.env.DB_DATABASE;
let created = false;
async function main() {
  try {
    if (!safe()) throw Error("Unsafe integration database target.");
    await control.query('CREATE DATABASE "' + target + '"');
    created = true;
    const env = {
      ...process.env,
      NODE_ENV: "test",
      KALIRENT_DATABASE_ADMIN: "1",
      DB_DATABASE: target,
      DB_USER: config.user,
      DB_PASSWORD: config.password,
      DOTENV_CONFIG_QUIET: "true",
    };
    const setup = spawnSync(
      process.execPath,
      ["scripts/database/setup-database.js"],
      {
        cwd: root,
        windowsHide: true,
        encoding: "utf8",
        timeout: 90000,
        env,
      },
    );
    fs.writeFileSync(
      path.join(output, "setup.log"),
      (setup.stdout || "") + (setup.stderr || ""),
    );
    if (setup.status !== 0)
      throw Object.assign(Error("Integration provisioning failed."), {
        code: "PROVISIONING_FAILED",
      });
    result.exitCode = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--test", "--test-timeout=120000", ...(process.argv.length>2 ? process.argv.slice(2).map(file => {
          if(!/^tests\/integration\/[a-z0-9-]+(?:\.integration)?\.test\.js$/.test(file)) throw Error('Invalid integration test path.');
          return file;
        }) : ["tests/integration/*.test.js"])],
        {
          cwd: root,
          windowsHide: true,
          env,
          stdio: "inherit",
        },
      );
      const timer = setTimeout(() => {
        child.kill();
      }, 15 * 60000);
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    result.passed = result.exitCode === 0;
    if (!result.passed) process.exitCode = 1;
  } finally {
    if (created) {
      if (!safe()) throw Error("Unsafe integration cleanup target.");
      await control.query('DROP DATABASE "' + target + '" WITH (FORCE)');
      result.disposableDatabaseRemoved = true;
    }
    await control.end();
    fs.writeFileSync(
      path.join(output, "results.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  }
}
main().catch((error) => {
  console.error(
    JSON.stringify({ code: error.code || "INTEGRATION_CHECK_FAILED" }),
  );
  process.exitCode = 1;
});

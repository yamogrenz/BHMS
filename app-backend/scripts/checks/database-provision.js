// A regression gate for a clean installation. Never targets the application DB.
require("../../src/config/environment");
require('../operations/job-secrets').load('migration');
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const root = path.resolve(__dirname, "../.."),
  name = "kalirent_check_" + randomUUID().replaceAll("-", "");
const output = path.join(root, "artifacts/release-checks");
fs.mkdirSync(output, { recursive: true });
const pool = new Pool({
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
});
let created = false;
const result = { isolatedDatabase: true, steps: [] };
async function main() {
  try {
    if (
      !/^kalirent_check_[a-f0-9]{32}$/.test(name) ||
      name === process.env.DB_DATABASE
    )
      throw Error("Unsafe check target");
    await pool.query('CREATE DATABASE "' + name + '"');
    created = true;
    for (const [step, script] of [
      ["setup", "setup-database.js"],
      ["migrate", "migrate.js"],
      ["repeat", "migrate.js"],
    ]) {
      const run = spawnSync(process.execPath, ["scripts/database/" + script], {
        cwd: root,
        windowsHide: true,
        encoding: "utf8",
        timeout: 90000,
        env: {
          ...process.env,
          DB_DATABASE: name,
          NODE_ENV: "test",
          DOTENV_CONFIG_QUIET: "true",
        },
      });
      fs.writeFileSync(
        path.join(output, "database-" + step + ".log"),
        (run.stdout || "") + (run.stderr || ""),
      );
      result.steps.push({ step, exitCode: run.status });
      if (run.status !== 0)
        throw Object.assign(Error("Provisioning failed"), {
          code: "PROVISIONING_FAILED",
        });
    }
  } finally {
    if (created) {
      if (
        !/^kalirent_check_[a-f0-9]{32}$/.test(name) ||
        name === process.env.DB_DATABASE
      )
        throw Error("Unsafe cleanup target");
      await pool.query('DROP DATABASE "' + name + '"');
      result.disposableDatabaseRemoved = true;
    }
    await pool.end();
    fs.writeFileSync(
      path.join(output, "database-provision.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  }
}
main().catch((error) => {
  console.error(
    JSON.stringify({ code: error.code || "DATABASE_CHECK_FAILED" }),
  );
  process.exitCode = 1;
});

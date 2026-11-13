const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { applyMigrations } = require("../../scripts/database/migration-runner");
const name = "20261114-test.sql",
  sql = "SELECT 42;";
async function fixture(run) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "kalirent-migration-test-"),
  );
  fs.writeFileSync(path.join(directory, name), sql);
  try {
    await run(directory);
  } finally {
    fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(directory);
  }
}
test("setup records the checksum inside its outer transaction; upgrade then skips the applied migration", () =>
  fixture(async (directory) => {
    const rows = [],
      calls = [];
    const client = {
      async query(text, values) {
        calls.push(text);
        if (text.startsWith("SELECT name,checksum")) return { rows };
        if (text.startsWith("INSERT INTO schema_migrations"))
          rows.push({ name: values[0], checksum: values[1] });
        return { rows: [] };
      },
    };
    await applyMigrations(client, { inTransaction: true, directory, log() {} });
    assert.equal(
      rows[0].checksum,
      crypto.createHash("sha256").update(sql).digest("hex"),
    );
    assert(!calls.includes("BEGIN") && !calls.includes("COMMIT"));
    await applyMigrations(client, { directory, log() {} });
    assert.equal(calls.filter((text) => text === sql).length, 1);
  }));
test("checksum drift is rejected without updating the ledger", () =>
  fixture(async (directory) => {
    const calls = [];
    const client = {
      async query(text) {
        calls.push(text);
        return {
          rows: text.startsWith("SELECT name,checksum")
            ? [{ name, checksum: "wrong" }]
            : [],
        };
      },
    };
    await assert.rejects(
      applyMigrations(client, { directory, log() {} }),
      (error) =>
        error.code === "MIGRATION_CHECKSUM_MISMATCH" &&
        error.migration === name,
    );
    assert(!calls.includes(sql));
    assert(calls.at(-1).includes("pg_advisory_unlock"));
  }));
test("a failed upgrade rolls back its migration and reports the filename", () =>
  fixture(async (directory) => {
    const calls = [];
    const client = {
      async query(text) {
        calls.push(text);
        if (text === sql)
          throw Object.assign(Error("SQL error"), { code: "42P07" });
        return { rows: [] };
      },
    };
    await assert.rejects(
      applyMigrations(client, { directory, log() {} }),
      (error) => error.code === "42P07" && error.migration === name,
    );
    assert(calls.includes("ROLLBACK"));
    assert(
      !calls.some((text) => text.startsWith("INSERT INTO schema_migrations")),
    );
  }));

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { migrationsDirectory } = require("../../src/config/paths");

// Setup and upgrades share one immutable ledger. Setup owns the transaction.
async function applyMigrations(
  client,
  {
    inTransaction = false,
    directory = migrationsDirectory,
    log = console.log,
  } = {},
) {
  await client.query(
    inTransaction
      ? "SELECT pg_advisory_xact_lock(hashtext('kalirent-schema-migrations'))"
      : "SELECT pg_advisory_lock(hashtext('kalirent-schema-migrations'))",
  );
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    );
    const applied = new Map(
      (
        await client.query("SELECT name,checksum FROM schema_migrations")
      ).rows.map((row) => [row.name, row.checksum]),
    );
    for (const name of fs
      .readdirSync(directory)
      .filter((name) => /^\d{8}-.+\.sql$/.test(name))
      .sort()) {
      const sql = fs.readFileSync(path.join(directory, name), "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      if (applied.has(name)) {
        if (applied.get(name) !== checksum)
          throw Object.assign(
            new Error(
              "An applied migration was edited. Restore its original bytes.",
            ),
            { code: "MIGRATION_CHECKSUM_MISMATCH", migration: name },
          );
        continue;
      }
      if (!inTransaction) await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
          [name, checksum],
        );
        if (!inTransaction) await client.query("COMMIT");
        log("Applied " + name);
      } catch (error) {
        if (!inTransaction) await client.query("ROLLBACK");
        error.migration = name;
        throw error;
      }
    }
  } finally {
    if (!inTransaction)
      await client.query(
        "SELECT pg_advisory_unlock(hashtext('kalirent-schema-migrations'))",
      );
  }
}
function migrationFailure(error, operation = "migration") {
  // Never print SQL, connection strings, row contents or credentials.
  console.error(
    JSON.stringify({
      event: operation + "_failed",
      migration: error.migration || null,
      code: error.code || "UNEXPECTED",
    }),
  );
}
module.exports = { applyMigrations, migrationFailure };

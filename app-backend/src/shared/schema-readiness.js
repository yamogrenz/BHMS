const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { migrationsDirectory } = require("../config/paths");
function expectedMigrations() {
  return new Map(
    fs
      .readdirSync(migrationsDirectory)
      .filter((name) => /^\d{8}-.+\.sql$/.test(name))
      .sort()
      .map((name) => [
        name,
        crypto
          .createHash("sha256")
          .update(fs.readFileSync(path.join(migrationsDirectory, name)))
          .digest("hex"),
      ]),
  );
}
async function assertSchemaReady(db) {
  const expected = expectedMigrations();
  const rows = (await db.query("SELECT name,checksum FROM schema_migrations"))
    .rows;
  const applied = new Map(rows.map((row) => [row.name, row.checksum]));
  for (const [name, checksum] of expected) {
    if (applied.get(name) !== checksum)
      throw Object.assign(
        new Error(
          "Database migrations are missing or do not match this release.",
        ),
        { code: "SCHEMA_NOT_READY", migration: name },
      );
  }
  if (rows.some((row) => !expected.has(row.name)))
    throw Object.assign(
      new Error("The database belongs to a different release."),
      { code: "SCHEMA_RELEASE_MISMATCH" },
    );
  const result = (
    await db.query(
      "SELECT to_regclass('auth_sessions') IS NOT NULL AND to_regclass('users') IS NOT NULL AND to_regclass('payments') IS NOT NULL AND to_regclass('payment_acknowledgments') IS NOT NULL AND to_regclass('room_utility_bill_photos') IS NOT NULL AND to_regclass('dashboard_revisions') IS NOT NULL AS ready",
    )
  ).rows[0];
  if (!result?.ready)
    throw Object.assign(new Error("Required application tables are missing."), {
      code: "SCHEMA_NOT_READY",
    });
}
module.exports = { expectedMigrations, assertSchemaReady };

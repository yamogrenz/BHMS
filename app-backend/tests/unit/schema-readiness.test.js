const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  expectedMigrations,
  assertSchemaReady,
} = require("../../src/shared/schema-readiness");
test("production schema readiness requires every exact release checksum and essential tables", async () => {
  const rows = [...expectedMigrations()].map(([name, checksum]) => ({
    name,
    checksum,
  }));
  let tables = true;
  const db = {
    async query(sql) {
      return {
        rows: sql.startsWith("SELECT name") ? rows : [{ ready: tables }],
      };
    },
  };
  await assertSchemaReady(db);
  const checksum = rows[0].checksum;
  rows[0].checksum = "changed";
  await assert.rejects(
    assertSchemaReady(db),
    (error) => error.code === "SCHEMA_NOT_READY",
  );
  rows[0].checksum = checksum;
  tables = false;
  await assert.rejects(
    assertSchemaReady(db),
    (error) => error.code === "SCHEMA_NOT_READY",
  );
});

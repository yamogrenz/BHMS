process.env.KALIRENT_DATABASE_ADMIN = "1";
const db = require("../../src/config/database");
const { applyMigrations, migrationFailure } = require("./migration-runner");
async function migrate() {
  let client;
  try {
    client = await db.connect();
    await applyMigrations(client);
    if (process.env.BACKUP_ROLE_VERIFIER) {
      await require("./backup-role")(client, process.env.BACKUP_ROLE_VERIFIER);
    }
  } finally {
    client?.release();
    await db.end();
  }
}
migrate().catch((error) => {
  migrationFailure(error);
  process.exitCode = 1;
});

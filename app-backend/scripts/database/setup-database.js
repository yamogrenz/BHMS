process.env.KALIRENT_DATABASE_ADMIN = "1";
const fs = require("fs");
const path = require("path");
const { schemaFile, migrationsDirectory } = require("../../src/config/paths");
const db = require("../../src/config/database");
const { applyMigrations, migrationFailure } = require("./migration-runner");

async function setupDatabase() {
  const schema = fs.readFileSync(schemaFile, "utf8");

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('kalirent-schema-migrations'))",
    );
    if (
      (await client.query("SELECT to_regclass('users') AS users")).rows[0].users
    ) {
      throw Object.assign(
        new Error("Database already initialized. Use npm run db:migrate."),
        { code: "SCHEMA_ALREADY_INITIALIZED" },
      );
    }
    await client.query(schema);
    await client.query(
      fs.readFileSync(path.join(migrationsDirectory, "messaging.sql"), "utf8"),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "tenant-gcash-payments.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "owner-gcash-gateway.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "owner-payment-accounts.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "platform-linked-payments.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "monthly-rent-approval.sql"),
        "utf8",
      ),
    );
    // This migration owns its transaction, so execute its statements inside this setup transaction.
    await client.query(
      fs
        .readFileSync(
          path.join(migrationsDirectory, "tenant-lease-invitations.sql"),
          "utf8",
        )
        .replace(/^BEGIN;|^COMMIT;/gm, ""),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "room-availability-waitlist.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "maintenance-requests.sql"),
        "utf8",
      ),
    );
    await client.query(
      fs.readFileSync(
        path.join(migrationsDirectory, "maintenance-request-photos.sql"),
        "utf8",
      ),
    );
    await applyMigrations(client, { inTransaction: true });
    await client.query("COMMIT");
    console.log("Boarding house tables were created successfully.");
  } catch (error) {
    await client.query("ROLLBACK");
    migrationFailure(error, "setup");
    process.exitCode = 1;
  } finally {
    client.release();
    await db.end();
  }
}

setupDatabase();

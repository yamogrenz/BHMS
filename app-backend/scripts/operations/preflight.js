require("../../src/config/environment");
const fs = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const execute = promisify(execFile);
const { uploadsDirectory } = require("../../src/config/paths");
const { assertSchemaReady } = require("../../src/shared/schema-readiness");
const { pgToolPath } = require("../../src/shared/pg-tools");
async function preflight({ local = false } = {}) {
  const results = [];
  const check = async (name, run) => {
    try {
      await run();
      results.push({ name, passed: true });
    } catch (error) {
      results.push({ name, passed: false, code: error.code || "CHECK_FAILED" });
    }
  };
  await check("production_configuration", async () => {
    if (!local && process.env.NODE_ENV !== "production")
      throw Object.assign(Error("Production mode is required."), {
        code: "PRODUCTION_MODE_REQUIRED",
      });
    require("../../src/config/security-environment").validate();
    require("../../src/config/trusted-proxies").trustedProxies();
  });
  const db = require("../../src/config/database");
  try {
    await check("schema_and_migration_checksums", () => assertSchemaReady(db));
    await check("restricted_runtime_database_role", async () => {
      const role = (
        await db.query(
          "SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user",
        )
      ).rows[0];
      if (!role || Object.values(role).some(Boolean))
        throw Object.assign(Error("Restricted runtime role required."), {
          code: "DATABASE_ROLE_TOO_POWERFUL",
        });
    });
    await check("dashboard_revision_privileges", async () => {
      const row = (
        await db.query(
          "SELECT bool_and(has_table_privilege(current_user,'dashboard_revisions',privilege)) AS ready FROM unnest(ARRAY['SELECT','INSERT','UPDATE']) AS privilege",
        )
      ).rows[0];
      if (!row?.ready)
        throw Object.assign(Error("Runtime revision access is missing."), {
          code: "DATABASE_GRANT_MISSING",
        });
    });
    await check("protected_metadata_permissions", async () => {
      const { rows: [result] } = await db.query(`
        SELECT has_table_privilege(current_user,'schema_migrations','INSERT,UPDATE,DELETE,TRUNCATE')
          OR has_table_privilege(current_user,'property_team_events','UPDATE,DELETE,TRUNCATE')
          OR has_table_privilege(current_user,'property_team_record_refs','UPDATE,DELETE,TRUNCATE') AS excessive`);
      if (result.excessive) throw Object.assign(Error("Restrict metadata permissions."), {code:"METADATA_WRITE_ACCESS"});
    });
    await check("persistent_upload_directory", async () => {
      await fs.access(
        uploadsDirectory,
        require("node:fs").constants.R_OK | require("node:fs").constants.W_OK,
      );
      const stats = await fs.statfs(uploadsDirectory);
      if (stats.bavail * stats.bsize < 256 * 1024 * 1024)
        throw Object.assign(Error("Insufficient upload disk space."), {
          code: "LOW_DISK_SPACE",
        });
    });
    for (const program of ["pg_dump", "pg_restore"])
      await check(program, () =>
        execute(pgToolPath(program), ["--version"], {
          windowsHide: true,
          timeout: 5000,
        }),
      );
    await check("video_validator", () =>
      execute(process.env.FFPROBE_PATH || "ffprobe", ["-version"], {
        windowsHide: true,
        timeout: 5000,
      }),
    );
  } finally {
    await db.end();
  }
  return {
    production: process.env.NODE_ENV === "production",
    passed: results.every((row) => row.passed),
    checks: results,
  };
}
if (require.main === module)
  preflight({ local: process.argv.includes("--local") })
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (!result.passed) process.exitCode = 1;
    })
    .catch((error) => {
      console.error(
        JSON.stringify({
          passed: false,
          code: error.code || "PREFLIGHT_FAILED",
        }),
      );
      process.exitCode = 1;
    });
module.exports = { preflight };

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
require("../../src/config/environment");
require('./job-secrets').load('backup');
const { backendRoot, uploadsDirectory } = require("../../src/config/paths");
const { seal, key } = require("../../src/shared/secret-box");
const hash = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");
function pgTool(program, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      require("../../src/shared/pg-tools").pgToolPath(program),
      args,
      {
        windowsHide: true,
        stdio: "ignore",
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          HOME: process.env.HOME,
          PGHOST: process.env.DB_HOST,
          PGPORT: process.env.DB_PORT,
          PGUSER: process.env.DB_USER,
          PGPASSWORD: process.env.DB_PASSWORD,
          ...(process.env.DB_SSL === "true"
            ? {
                PGSSLMODE: "verify-full",
                ...(process.env.DB_SSL_CA_FILE
                  ? { PGSSLROOTCERT: process.env.DB_SSL_CA_FILE }
                  : {}),
              }
            : {}),
        },
      },
    );
    child.once("error", () =>
      reject(
        new Error("PostgreSQL backup tool could not start. Configure PG_BIN."),
      ),
    );
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error("PostgreSQL backup failed.")),
    );
  });
}
async function copyFiles(source, dest, files = [], prefix = "") {
  for (const entry of await fs
    .readdir(source, { withFileTypes: true })
    .catch((error) => (error.code === "ENOENT" ? [] : Promise.reject(error)))) {
    if (entry.isSymbolicLink())
      throw new Error("Backups cannot follow symbolic links.");
    const name = path.posix.join(prefix, entry.name),
      from = path.join(source, entry.name),
      to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(to, { recursive: true });
      await copyFiles(from, to, files, name);
    } else if (entry.isFile()) {
      const data = await fs.readFile(from);
      await fs.writeFile(to, data, { flag: "wx" });
      files.push({ path: name, size: data.length, sha256: hash(data) });
    }
  }
  return files;
}
async function backup({ directory = process.env.BACKUP_DIRECTORY, fetchUploads } = {}) {
  key("BACKUP_ENCRYPTION_KEY"); // Fail before writing any private data if the key is unavailable.
  if ([process.env.JWT_SECRET, process.env.AUTH_DATA_KEY].some(value =>
    value?.toLowerCase() === process.env.BACKUP_ENCRYPTION_KEY.toLowerCase()))
    throw new Error('Backup encryption requires an independent key.');
  const base = path.resolve(
    directory || path.join(backendRoot, "backups"),
  );
  if (base === uploadsDirectory || base.startsWith(uploadsDirectory + path.sep))
    throw new Error("Backup destination cannot be inside uploads.");
  const dest = path.join(base, new Date().toISOString().replace(/[:.]/g, "-"));
  await fs.mkdir(path.join(dest, "uploads"), { recursive: true, mode: 0o700 });
  const raw = path.join(dest, ".database.dump.raw");
  try {
    await pgTool("pg_dump", [
      "--format=custom",
      "--schema=public", // Only the application schema; unrelated/test schemas are not release data.
      "--no-owner",
      "--no-privileges",
      "--file",
      raw,
      "--dbname",
      process.env.DB_DATABASE,
    ]);
    const source = fetchUploads ? await fetchUploads() : uploadsDirectory;
    const files = await copyEncrypted(
      source,
      path.join(dest, "uploads"),
    );
    const dump = await fs.readFile(raw);
    await fs.writeFile(
      path.join(dest, "database.dump.enc"),
      seal(dump, "database.dump", "BACKUP_ENCRYPTION_KEY"),
      { flag: "wx", mode: 0o600 },
    );
    await fs.writeFile(
      path.join(dest, "manifest.json"),
      JSON.stringify(
        {
          version: 2,
          encrypted: seal(
            Buffer.from(
              JSON.stringify({
                version: 2,
                createdAt: new Date().toISOString(),
                database: {
                  file: "database.dump",
                  size: dump.length,
                  sha256: hash(dump),
                },
                files,
              }),
            ),
            "backup-manifest",
            "BACKUP_ENCRYPTION_KEY",
          ),
        },
        null,
        2,
      ),
    );
    console.log(`Backup completed with ${files.length} uploads: ${dest}`);
    return dest;
  } catch (error) {
    await fs.writeFile(
      path.join(dest, "INCOMPLETE"),
      "This backup failed. Do not restore it.",
    );
    throw error;
  } finally {
    await fs.unlink(raw).catch(() => {});
  }
}
async function copyEncrypted(source, dest, files = [], prefix = "") {
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    if (entry.isSymbolicLink())
      throw new Error("Backups cannot follow symbolic links.");
    const name = path.posix.join(prefix, entry.name),
      from = path.join(source, entry.name),
      to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(to, { recursive: true, mode: 0o700 });
      await copyEncrypted(from, to, files, name);
    } else if (entry.isFile()) {
      const data = await fs.readFile(from);
      await fs.writeFile(
        to + ".enc",
        seal(data, "uploads/" + name, "BACKUP_ENCRYPTION_KEY"),
        {
          flag: "wx",
          mode: 0o600,
        },
      );
      files.push({ path: name, size: data.length, sha256: hash(data) });
    }
  }
  return files;
}
if (require.main === module)
  backup().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { hash, pgTool, copyFiles, copyEncrypted, backup };

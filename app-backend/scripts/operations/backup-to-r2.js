const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { backup } = require("./backup");
const { verify } = require("./restore");
const { uploadsDirectory } = require("../../src/config/paths");

const execute = promisify(execFile);

function r2Settings() {
  const bucket = process.env.R2_BACKUP_BUCKET || "";
  const endpoint = process.env.R2_S3_ENDPOINT || "";
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
    throw new Error("Set R2_BACKUP_BUCKET to the private bucket name.");
  if (!/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\/?$/i.test(endpoint))
    throw new Error("Set R2_S3_ENDPOINT to the HTTPS S3 endpoint from Cloudflare.");
  if (!process.env.UPLOAD_DIRECTORY && !process.env.UPLOAD_EXPORT_HOST)
    throw new Error("Set UPLOAD_DIRECTORY to the upload folder to include in the backup.");
  return { bucket, endpoint };
}

async function runTool(program, args, env) {
  try {
    return (await execute(program, args, { windowsHide: true, env })).stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(program + " must be installed.");
    throw new Error(program + " failed. Check the backup job configuration and credentials.");
  }
}

function toolEnvironment(includeAws) {
  const systemKeys = new Set([
    "PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME",
    "USERPROFILE", "APPDATA", "LOCALAPPDATA",
  ]);
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      systemKeys.has(name.toUpperCase()) || (includeAws && name.startsWith("AWS_")),
    ),
  );
}

async function backupToR2() {
  const { bucket, endpoint } = r2Settings();
  const remote = Boolean(process.env.UPLOAD_EXPORT_HOST);
  if (process.env.RAILWAY_ENVIRONMENT_ID && (!remote || process.env.DB_SSL !== "true" ||
      !process.env.DB_SSL_CA_FILE || process.env.DB_USER !== "kalirent_backup"))
    throw new Error("Railway backups require the live upload export and verified read-only database connection.");
  if (!remote && !(await fs.stat(uploadsDirectory)).isDirectory())
    throw new Error("The configured uploads path must be a directory.");
  const awsEnvironment = { ...toolEnvironment(true), AWS_PAGER: "" };
  const s3Options = ["--endpoint-url", endpoint, "--region", "auto"];
  await runTool("aws", [
    "s3api", "list-objects-v2", "--bucket", bucket, "--max-keys", "1", "--no-paginate",
    ...s3Options,
  ], awsEnvironment);

  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "kalirent-r2-"));
  try {
    const folder = await backup({
      directory: tempDirectory,
      fetchUploads: remote ? () => require("./fetch-uploads")(tempDirectory) : undefined,
    });
    const manifest = await verify(folder);
    if (manifest.version !== 2) throw new Error("An encrypted backup is required.");
    if (remote && !manifest.files.length)
      throw new Error("Empty production uploads. Check the Backend volume.");
    const archiveName = "kalirent-" + path.basename(folder) + ".tar";
    const archivePath = path.join(tempDirectory, archiveName);
    await runTool("tar", [
      "-cf", archivePath, "-C", folder, "manifest.json", "database.dump.enc", "uploads",
    ], toolEnvironment(false));
    const key = "weekly/" + archiveName;
    const { size } = await fs.stat(archivePath);
    await runTool("aws", [
      "s3", "cp", archivePath, "s3://" + bucket + "/" + key, "--only-show-errors",
      ...s3Options,
    ], awsEnvironment);
    const uploadedSize = await runTool("aws", [
      "s3api", "head-object", "--bucket", bucket, "--key", key,
      "--query", "ContentLength", "--output", "text", ...s3Options,
    ], awsEnvironment);
    if (uploadedSize.trim() !== String(size))
      throw new Error("R2 reported an unexpected archive size.");
    const downloaded = path.join(tempDirectory, "readback.tar");
    await runTool("aws", [
      "s3", "cp", "s3://" + bucket + "/" + key, downloaded, "--only-show-errors",
      ...s3Options,
    ], awsEnvironment);
    const digest = async (file) => {
      const hash = require("node:crypto").createHash("sha256");
      for await (const chunk of require("node:fs").createReadStream(file)) hash.update(chunk);
      return hash.digest("hex");
    };
    if (await digest(archivePath) !== await digest(downloaded))
      throw new Error("The downloaded archive failed SHA-256 verification.");
    console.log("Verified encrypted backup uploaded to s3://" + bucket + "/" + key);
  } finally {
    await fs.rm(tempDirectory, { recursive: true, force: true });
  }
}

backupToR2().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

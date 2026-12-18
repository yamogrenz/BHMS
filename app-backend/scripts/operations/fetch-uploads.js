const fs = require("node:fs/promises");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// The private Backend listener always exports /data/uploads as a tar stream.
// It accepts one dedicated client key and disallows shells and forwarding.
module.exports = async function fetchUploads(work) {
  const host = process.env.UPLOAD_EXPORT_HOST;
  if (!/^[a-z0-9-]+\.railway\.internal$/.test(host))
    throw new Error("Expected a private Railway upload host.");
  const key = path.join(work, "key");
  const knownHosts = path.join(work, "known_hosts");
  const archive = path.join(work, "uploads.tar");
  const folder = path.join(work, "source");
  await fs.mkdir(folder, { mode: 0o700 });
  await fs.writeFile(key, process.env.UPLOAD_CLIENT_KEY.trim().replaceAll("\r", "") + "\n", { mode: 0o600 });
  await fs.writeFile(knownHosts, `[${host}]:2222 ${process.env.UPLOAD_HOST_PUBLIC_KEY.trim()}\n`);
  const output = await fs.open(archive, "wx", 0o600);
  const env = { PATH: process.env.PATH };
  try {
    const result = spawnSync("ssh", [
      "-T", "-F", "/dev/null", "-p", "2222", "-i", key,
      "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "ConnectTimeout=15",
      "-o", "StrictHostKeyChecking=yes", "-o", "GlobalKnownHostsFile=/dev/null",
      "-o", "UserKnownHostsFile=" + knownHosts, "node@" + host, "export-uploads",
    ], { env, timeout: 600000, stdio: ["ignore", output.fd, "inherit"] });
    if (result.status !== 0) throw new Error("Backend upload export failed.");
  } finally {
    await output.close();
    await fs.unlink(key);
  }
  const extracted = spawnSync("tar", [
    "-xf", archive, "--no-same-owner", "--no-same-permissions", "-C", folder,
  ], { env, timeout: 300000, stdio: "ignore" });
  if (extracted.status !== 0) throw new Error("Invalid upload archive.");
  await fs.unlink(archive);
  return folder;
};

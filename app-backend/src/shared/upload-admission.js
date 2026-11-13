const fs = require("node:fs/promises");
const path = require("node:path");
const { uploadsDirectory, backendRoot } = require("../config/paths");
const MB = 1024 * 1024;
const setting = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};
function hasPhoto(value, depth = 0) {
  if (typeof value === "string") return value.startsWith("data:image/");
  if (!value || typeof value !== "object" || depth > 4) return false;
  return Object.values(value)
    .slice(0, 100)
    .some((item) => hasPhoto(item, depth + 1));
}
async function directoryBytes(directory, ceiling) {
  let total = 0;
  for (const entry of await fs
    .readdir(directory, { withFileTypes: true })
    .catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory())
      total += await directoryBytes(filename, ceiling - total);
    else if (entry.isFile()) total += (await fs.stat(filename)).size;
    if (total > ceiling) break;
  }
  return total;
}
function uploadAdmission({
  db,
  storageUsage = directoryBytes,
  disk = () =>
    fs.statfs(uploadsDirectory).catch((error) => {
      if (error.code === "ENOENT") return fs.statfs(backendRoot);
      throw error;
    }),
  consume = require("./persistent-rate-limit").consume,
} = {}) {
  let active = 0,
    usage = 0,
    measuredAt = 0,
    measure;
  const accounts = new Set();
  return async (req, res, next) => {
    if (req.uploadAdmitted) return next();
    const length = Number(req.headers["content-length"] || 0),
      type = req.headers["content-type"] || "";
    const candidate =
      req.sessionUser &&
      ["POST", "PUT", "PATCH"].includes(req.method) &&
      (/multipart\/form-data/i.test(type) ||
        (/application\/json/i.test(type) &&
          (length > 64 * 1024 ||
            req.headers["transfer-encoding"] ||
            hasPhoto(req.body))));
    if (!candidate) return next();
    const account = String(req.sessionUser.id);
    if (active >= setting("MAX_CONCURRENT_UPLOADS", 2) || accounts.has(account))
      return res
        .set("Retry-After", "3")
        .status(429)
        .json({
          message:
            "Another upload is being prepared. Please try again in a moment.",
        });
    active++;
    accounts.add(account);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      active--;
      accounts.delete(account);
    };
    res.once("finish", release);
    res.once("close", release);
    try {
      const limit = await consume(
        db,
        "upload",
        account,
        setting("MAX_UPLOAD_REQUESTS_PER_DAY", 200),
        86400000,
      );
      if (!limit.allowed) {
        release();
        return res
          .set("Retry-After", String(limit.retry))
          .status(429)
          .json({
            message:
              "Your upload allowance has been reached. Please try again later.",
          });
      }
      const storageLimit = setting(
          "UPLOAD_STORAGE_QUOTA_BYTES",
          10 * 1024 * MB,
        ),
        databaseLimit = setting("UPLOAD_DATABASE_QUOTA_BYTES", 10 * 1024 * MB);
      if (Date.now() - measuredAt > 30000) {
        measure ??= storageUsage(uploadsDirectory, storageLimit)
          .then((bytes) => {
            usage = bytes;
            measuredAt = Date.now();
          })
          .finally(() => {
            measure = null;
          });
        await measure;
      }
      const stats = await disk();
      const databaseSize = Number(
        (
          await db.query(
            "SELECT pg_database_size(current_database())::text AS bytes",
          )
        ).rows[0].bytes,
      );
      const reservation = length > 0 ? Math.max(length, 5 * MB) : 42 * MB;
      if (
        usage + reservation > storageLimit ||
        databaseSize + reservation > databaseLimit ||
        stats.bavail * stats.bsize < reservation + 256 * MB
      ) {
        release();
        return res
          .status(413)
          .json({
            message:
              "Upload storage is currently full. Contact support before uploading more files.",
          });
      }
      // Reserve this request until the next disk measurement, even if it later
      // fails, so concurrent requests cannot all claim the same free capacity.
      usage += reservation;
      req.uploadAdmitted = true;
      next();
    } catch (error) {
      release();
      next(error);
    }
  };
}
module.exports = { uploadAdmission, directoryBytes };

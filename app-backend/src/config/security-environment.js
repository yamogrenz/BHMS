function validate(env = process.env) {
  for (const name of [
    "MAX_CONCURRENT_UPLOADS",
    "MAX_UPLOAD_REQUESTS_PER_DAY",
    "UPLOAD_STORAGE_QUOTA_BYTES",
    "UPLOAD_DATABASE_QUOTA_BYTES",
  ]) {
    if (
      env[name] !== undefined &&
      (!/^\d+$/.test(env[name]) ||
        !Number.isSafeInteger(Number(env[name])) ||
        Number(env[name]) < 1)
    )
      throw new Error(name + " must be a positive integer.");
  }
  if (env.NODE_ENV !== "production") return;
  if (
    env.UPLOAD_DIRECTORY &&
    !require("node:path").isAbsolute(env.UPLOAD_DIRECTORY)
  )
    throw new Error(
      "Production UPLOAD_DIRECTORY must be an absolute persistent storage path.",
    );
  if (env.KALIRENT_DATABASE_ADMIN === "1")
    throw new Error(
      "Migration database credentials must never be enabled in the production API.",
    );
  if (!/^[a-f0-9]{64,}$/i.test(env.JWT_SECRET || ""))
    throw new Error(
      "Production requires a random JWT_SECRET of at least 32 bytes encoded as hex.",
    );
  for (const name of ["AUTH_DATA_KEY", "BACKUP_ENCRYPTION_KEY"]) {
    if (!/^[a-f0-9]{64}$/i.test(env[name] || ""))
      throw new Error(
        "Production requires " + name + " (32 random bytes as hex).",
      );
  }
  if (
    new Set([env.JWT_SECRET, env.AUTH_DATA_KEY, env.BACKUP_ENCRYPTION_KEY])
      .size !== 3
  )
    throw new Error("Use independent authentication, signing and backup keys.");
  const url = new URL(env.APP_PUBLIC_URL);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("APP_PUBLIC_URL must be the HTTPS frontend origin.");
  if (
    !env.DB_USER ||
    ["postgres", "root", "admin"].includes(env.DB_USER.toLowerCase()) ||
    env.DB_USER === env.MIGRATION_DB_USER
  )
    throw new Error("Use a dedicated restricted runtime database user.");
  if (
    (env.CORS_ORIGINS || "")
      .split(",")
      .filter(Boolean)
      .some((v) => {
        try {
          const u = new URL(v.trim());
          return (
            u.protocol !== "https:" ||
            u.origin !== v.trim() ||
            u.hostname.includes("*")
          );
        } catch {
          return true;
        }
      })
  )
    throw new Error("CORS_ORIGINS must contain exact HTTPS origins.");
  if (
    !["localhost", "127.0.0.1", "::1"].includes(env.DB_HOST) &&
    env.DB_SSL !== "true"
  )
    throw new Error(
      "Remote production database connections require verified TLS (DB_SSL=true).",
    );
  if (
    !env.RESEND_API_KEY ||
    !env.INVITATION_EMAIL_FROM ||
    /@resend\.dev/i.test(env.INVITATION_EMAIL_FROM)
  )
    throw new Error(
      "Production email requires a configured sender on your verified domain.",
    );
}
module.exports = { validate };

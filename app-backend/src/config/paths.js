const path = require("node:path");

// Persistent data stays at the backend root, regardless of the launch directory.
const backendRoot = path.resolve(__dirname, "../..");
module.exports = Object.freeze({
  backendRoot,
  envFile: path.join(backendRoot, ".env"),
  get uploadsDirectory() {
    return process.env.UPLOAD_DIRECTORY
      ? path.resolve(backendRoot, process.env.UPLOAD_DIRECTORY)
      : path.join(backendRoot, "uploads");
  },
  paymentCredentialKey: path.join(
    backendRoot,
    ".private",
    "payment-credentials.key",
  ),
  schemaFile: path.join(backendRoot, "database", "schema.sql"),
  migrationsDirectory: path.join(backendRoot, "database", "migrations"),
});

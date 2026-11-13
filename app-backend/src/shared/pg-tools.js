const fs = require("node:fs");
const path = require("node:path");
function pgToolPath(program, env = process.env, platform = process.platform) {
  if (!["pg_dump", "pg_restore"].includes(program))
    throw new Error("Unsupported database tool.");
  if (env.PG_BIN)
    return path.join(
      env.PG_BIN,
      program + (platform === "win32" ? ".exe" : ""),
    );
  if (platform === "win32") {
    const root = path.join(
      env.ProgramFiles || "C:\\Program Files",
      "PostgreSQL",
    );
    const versions = fs.existsSync(root)
      ? fs
          .readdirSync(root)
          .filter((name) => /^\d+$/.test(name))
          .sort((a, b) => Number(b) - Number(a))
      : [];
    for (const version of versions) {
      const tool = path.join(root, version, "bin", program + ".exe");
      if (fs.existsSync(tool)) return tool;
    }
  }
  return program;
}
module.exports = { pgToolPath };

// Real application API plus built frontend; no mocked HTTP responses or workers.
require("../../src/config/environment");
const express = require("express"),
  path = require("node:path");
const api = require("../../src/app"),
  db = require("../../src/config/database");
const app = express(),
  assets = path.resolve(__dirname, "../../../app-ui/dist/app-ui/browser");
app.use((req, res, next) =>
  /^\/(api|uploads)(\/|$)/.test(req.path) ? api(req, res, next) : next(),
);
app.use(express.static(assets));
app.get("/{*path}", (_req, res) =>
  res.sendFile(path.join(assets, "index.html")),
);
const server = app.listen(0, "127.0.0.1", () => {
  const origin = "http://kalirent.test:" + server.address().port;
  process.env.CORS_ORIGINS = origin;
  process.env.APP_PUBLIC_URL = origin;
  process.send?.({ origin });
});
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close(async () => {
    await db.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on("message", (message) => {
  if (message === "stop") void close();
});
process.on("SIGTERM", () => void close());

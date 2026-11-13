const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { validate } = require("../../src/config/security-environment");

test("upload admission configuration rejects disabled or invalid resource limits", () => {
  for (const setting of [
    "MAX_CONCURRENT_UPLOADS",
    "MAX_UPLOAD_REQUESTS_PER_DAY",
    "UPLOAD_STORAGE_QUOTA_BYTES",
    "UPLOAD_DATABASE_QUOTA_BYTES",
  ]) {
    for (const value of ["0", "-1", "NaN", "1.5", "9007199254740992"])
      assert.throws(() => validate({ [setting]: value }), new RegExp(setting));
    assert.doesNotThrow(() => validate({ [setting]: "200" }));
  }
});

test("production never listens before schema readiness and shutdown handles pending startup", async () => {
  const listeners = {},
    calls = [];
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  const processStub = {
    env: { NODE_ENV: "production" },
    on(event, callback) {
      listeners[event] = callback;
    },
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../../src/server.js"), "utf8"),
    {
      process: processStub,
      console: { log() {}, error() {} },
      setTimeout() {
        return { unref() {} };
      },
      require(name) {
        if (name === "./config/environment") return {};
        if (name === "./config/security-environment") return { validate() {} };
        if (name === "./shared/schema-readiness")
          return { assertSchemaReady: () => ready };
        if (name === "./config/database")
          return {
            async end() {
              calls.push("database closed");
            },
          };
        if (name === "./app")
          return {
            listen() {
              calls.push("listen");
              return {};
            },
          };
        throw Error("Unexpected dependency: " + name);
      },
    },
  );
  assert.deepEqual(calls, []);
  listeners.SIGTERM();
  await Promise.resolve();
  assert.deepEqual(calls, ["database closed"]);
  resolveReady();
  await ready;
  await Promise.resolve();
  assert(
    !calls.includes("listen"),
    "A stopped startup must not begin listening later",
  );
});

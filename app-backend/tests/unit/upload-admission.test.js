const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { uploadAdmission } = require("../../src/shared/upload-admission");
const request = (id) => ({
  sessionUser: { id },
  method: "POST",
  headers: { "content-length": "102400", "content-type": "application/json" },
});
const response = () =>
  Object.assign(new EventEmitter(), {
    code: 200,
    headers: {},
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      this.emit("finish");
      return this;
    },
  });
const options = () => ({
  db: {
    async query() {
      return { rows: [{ bytes: "1024" }] };
    },
  },
  consume: async () => ({ allowed: true }),
  storageUsage: async () => 0,
  disk: async () => ({ bavail: 1e9, bsize: 4096 }),
});
test("large uploads are bounded globally and per account and release slots on disconnect", async () => {
  const guard = uploadAdmission(options());
  let calls = 0;
  const a = response(),
    b = response();
  await guard(request(1), a, () => calls++);
  await guard(request(2), b, () => calls++);
  const full = response();
  await guard(request(3), full, () => calls++);
  assert.equal(full.code, 429);
  assert.equal(calls, 2);
  a.emit("close");
  const same = response();
  await guard(request(2), same, () => calls++);
  assert.equal(same.code, 429);
  const available = response();
  await guard(request(3), available, () => calls++);
  assert.equal(calls, 3);
  available.emit("finish");
  b.emit("finish");
});
test("storage/database quotas reject uploads before a body is decoded", async () => {
  const settings = options();
  settings.db.query = async () => ({
    rows: [{ bytes: String(100 * 1024 ** 3) }],
  });
  const guard = uploadAdmission(settings),
    res = response();
  let next = false;
  await guard(request(1), res, () => {
    next = true;
  });
  assert.equal(res.code, 413);
  assert.equal(next, false);
});
test("ordinary requests bypass upload admission and quota errors fail closed without leaking slots", async () => {
  const settings = options();
  let error = true;
  settings.db.query = async () => {
    if (error) throw Error("Unavailable");
    return { rows: [{ bytes: "1" }] };
  };
  const guard = uploadAdmission(settings);
  let failure;
  await guard(request(1), response(), (err) => {
    failure = err;
  });
  assert(failure);
  error = false;
  let passed = false;
  const res = response();
  await guard(request(1), res, (err) => {
    assert(!err);
    passed = true;
  });
  assert(passed);
  res.emit("finish");
  await guard({ method: "GET", headers: {} }, response(), () => {
    passed = true;
  });
});
test("persistent daily upload allowance returns a retry response", async () => {
  const settings = options();
  settings.consume = async () => ({ allowed: false, retry: 60 });
  const guard = uploadAdmission(settings),
    res = response();
  await guard(request(1), res, () =>
    assert.fail("Rejected upload must not continue"),
  );
  assert.equal(res.code, 429);
  assert.equal(res.headers["Retry-After"], "60");
});
test("small prepared photos are admitted after JSON parsing without charging large requests twice", async () => {
  let charged = 0;
  const settings = options();
  settings.consume = async () => {
    charged++;
    return { allowed: true };
  };
  const guard = uploadAdmission(settings);
  const small = {
    ...request(1),
    headers: { "content-length": "100", "content-type": "application/json" },
    body: { photos: { electricity: "data:image/png;base64,AAAA" } },
  };
  const res = response();
  let called = 0;
  await guard(small, res, () => called++);
  await guard(small, res, () => called++);
  assert.equal(charged, 1);
  assert.equal(called, 2);
  res.emit("finish");
});

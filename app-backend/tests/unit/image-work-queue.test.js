const { test } = require("node:test");
const assert = require("node:assert/strict");
const { imageWork } = require("../../src/features/images/image-work-queue");
test("image decoding has a bounded queue and releases its permit after failure", async () => {
  let release;
  const first = imageWork(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const pending = Array.from({ length: 4 }, (_, index) =>
    imageWork(async () => index),
  );
  await assert.rejects(
    imageWork(async () => 9),
    (error) => error.status === 429,
  );
  release(1);
  assert.equal(await first, 1);
  assert.deepEqual(await Promise.all(pending), [0, 1, 2, 3]);
  await assert.rejects(
    imageWork(async () => {
      throw Error("Decode failed");
    }),
    /Decode failed/,
  );
  assert.equal(await imageWork(async () => 42), 42);
});

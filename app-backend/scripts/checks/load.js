// Bounded read-only load probe. Remote targets require an explicit opt-in.
const fs = require("node:fs"),
  path = require("node:path");
const args = process.argv.slice(2),
  option = (name, fallback) => {
    const value = args.find((arg) => arg.startsWith("--" + name + "="));
    return value ? value.slice(name.length + 3) : fallback;
  };
async function main() {
  const base = new URL(option("base-url", ""));
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password
  )
    throw Error("Specify an HTTP(S) origin without credentials.");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) &&
    !args.includes("--allow-remote")
  )
    throw Error(
      "Remote load tests require --allow-remote and authorization for the target.",
    );
  const count = Number(option("requests", "100")),
    concurrency = Number(option("concurrency", "5"));
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 1000 ||
    !Number.isInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > 20
  )
    throw Error("Use 1–1000 requests and 1–20 concurrent workers.");
  const endpoint = new URL(option("path", "/api/system/ready"), base);
  if (endpoint.origin !== base.origin || !endpoint.pathname.startsWith("/api/"))
    throw Error("Choose an API path on the same origin.");
  const durations = [],
    statuses = {};
  let next = 0;
  async function worker() {
    while (next++ < count) {
      const start = performance.now();
      let status = 0;
      try {
        const response = await fetch(endpoint, {
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: process.env.LOAD_ACCESS_TOKEN
            ? { Authorization: "Bearer " + process.env.LOAD_ACCESS_TOKEN }
            : {},
        });
        status = response.status;
        await response.arrayBuffer();
      } catch {}
      durations.push(performance.now() - start);
      statuses[status] = (statuses[status] || 0) + 1;
    }
  }
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  durations.sort((a, b) => a - b);
  const result = {
    requests: durations.length,
    concurrency,
    path: endpoint.pathname,
    statuses,
    durationMs: Math.round(performance.now() - started),
    p50Ms: Math.round(durations[Math.floor(durations.length * 0.5)]),
    p95Ms: Math.round(
      durations[
        Math.min(durations.length - 1, Math.floor(durations.length * 0.95))
      ],
    ),
    errors: Object.entries(statuses).reduce(
      (sum, [code, n]) =>
        sum + (Number(code) < 200 || Number(code) >= 400 ? n : 0),
      0,
    ),
  };
  const directory = path.resolve(__dirname, "../../artifacts/release-checks");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, "load.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
  if (result.errors) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

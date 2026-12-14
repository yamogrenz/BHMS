const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { spawn } = require("node:child_process");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function browserDriver({ width = 1366, height = 768, downloads, secureOrigin } = {}) {
  const profile = fs.mkdtempSync(
    path.join(os.tmpdir(), "kalirent-live-browser-"),
  );
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const executable =
    process.env.BROWSER_PATH ||
    (process.platform === "win32"
      ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
      : "google-chrome");
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--no-proxy-server",
      "--host-resolver-rules=MAP kalirent.test 127.0.0.1",
      ...(secureOrigin ? ["--unsafely-treat-insecure-origin-as-secure=" + secureOrigin] : []),
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=" + port,
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let startupError;
  child.once("error", (error) => {
    startupError = error;
  });
  let socket;
  const pending = new Map(),
    errors = [];
  let serial = 0;
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const waitForExit = async (timeout) => {
    if (exited()) return;
    await Promise.race([
      new Promise((resolve) => child.once("close", resolve)),
      sleep(timeout),
    ]);
  };
  async function close() {
    if (socket?.readyState === WebSocket.OPEN) {
      try {
        await Promise.race([send("Browser.close"), sleep(1000)]);
      } catch {}
      socket.close();
    }
    // Allow Chromium's child processes to release their profile handles before
    // terminating the parent. Killing it immediately can strand Crashpad locks.
    await waitForExit(5000);
    if (!exited()) {
      child.kill();
      await waitForExit(2000);
    }
    for (const request of pending.values()) request.reject(Error("Browser closed"));
    pending.clear();
    const resolved = path.resolve(profile),
      parent = path.resolve(os.tmpdir());
    if (
      path.dirname(resolved) !== parent ||
      !path.basename(resolved).startsWith("kalirent-live-browser-")
    )
      throw Error("Unsafe browser profile cleanup");
    await fsp.rm(resolved, {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 250,
    });
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error("Browser command timed out: " + method));
      }, 20000);
      pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  try {
    let target;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (startupError) throw startupError;
      try {
        target = (
          await (await fetch("http://127.0.0.1:" + port + "/json")).json()
        ).find((row) => row.type === "page");
        if (target) break;
      } catch {}
      await sleep(100);
    }
    if (!target) throw Error("Browser did not start. Configure BROWSER_PATH.");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    socket.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const request = pending.get(data.id);
        if (request) {
          pending.delete(data.id);
          data.error
            ? request.reject(Error(data.error.message))
            : request.resolve(data.result);
        }
      } else if (data.method === "Runtime.exceptionThrown")
        errors.push(
          data.params.exceptionDetails.exception?.description ||
            data.params.exceptionDetails.text,
        );
    });
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 850,
    });
    if (downloads)
      await send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: path.resolve(downloads),
      });
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails)
        throw Error(
          result.exceptionDetails.exception?.description ||
            result.exceptionDetails.text,
        );
      return result.result.value;
    };
    const ready = async (selector) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (
          await evaluate(
            `!!document.querySelector(${JSON.stringify(selector)})`,
          )
        ) {
          await sleep(120);
          return;
        }
        await sleep(100);
      }
      throw Error(
        "Live UI did not render " +
          selector +
          "; " +
          (await evaluate("document.body.innerText.slice(-1200)")),
      );
    };
    const click = async (selector) => {
      await ready(selector);
      await evaluate(
        `document.querySelector(${JSON.stringify(selector)}).click()`,
      );
    };
    const fill = async (selector, value) => {
      await ready(selector);
      await evaluate(
        `(()=>{const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`,
      );
    };
    return {
      send,
      evaluate,
      ready,
      click,
      fill,
      errors,
      close,
      navigate: async (url) => {
        await send("Page.navigate", { url });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
module.exports = { browserDriver, sleep };

import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

// Signed-out smoke tests via Chromium's DevTools protocol; no extra test packages.
const base = process.env.TEST_APP_URL || "http://127.0.0.1:5000";
const temp = await mkdtemp(path.join(os.tmpdir(), "runsecrets-browser-"));
const chrome = spawn(process.env.CHROMIUM_PATH || "chromium", [
  "--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=9223", `--user-data-dir=${temp}`, "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
try {
  let target;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      target = await (await fetch("http://127.0.0.1:9223/json/new?about:blank", { method: "PUT" })).json();
      break;
    } catch { await sleep(100); }
  }
  assert(target?.webSocketDebuggerUrl, "Chromium did not become ready");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let counter = 0;
  const pending = new Map();
  const exceptions = [];
  const failedRequests = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    if (message.method === "Network.responseReceived" && message.params.response.status >= 500 && message.params.response.url.startsWith(base)) {
      failedRequests.push(message.params.response.url);
    }
    if (message.id && pending.has(message.id)) {
      const { resolve, reject, timeout } = pending.get(message.id);
      clearTimeout(timeout); pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++counter;
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 15000);
      pending.set(id, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  const navigate = async (route) => {
    await send("Page.navigate", { url: `${base}${route}` });
    for (let i = 0; i < 60; i++) {
      const ready = await evaluate("document.readyState === 'complete' && document.body.innerText.length > 80").catch(() => false);
      if (ready) { await sleep(120); return; }
      await sleep(100);
    }
    throw new Error(`Page did not render: ${route}`);
  };
  for (const route of ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/explore", "/trending", "/confessions", "/communities", "/safety"]) {
    await navigate(route);
    assert(await evaluate("document.body.innerText.includes('RUN') || document.querySelector('[aria-label=\"RUNSecrets home\"]') !== null"), `Brand missing on ${route}`);
    assert(!await evaluate("document.body.innerText.includes('Something went wrong')"), `Crash state on ${route}`);
    console.log(`PASS route ${route}`);
  }
  for (const route of ["/settings", "/bookmarks", "/notifications"]) {
    await navigate(route);
    assert(await evaluate("location.pathname === '/login'"), `Private page not protected: ${route}`);
    console.log(`PASS guest guard ${route}`);
  }
  await navigate("/login");
  const unconfigured = await evaluate("document.body.innerText.includes('Supabase setup is not complete')");
  if (unconfigured) {
  await evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [selector,value] of [['input[type=email]','student@example.invalid'],['input[type=password]','test-password-only']]) {
      const input = document.querySelector(selector); setter.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true}));
    }
  })()`);
  await sleep(100);
  await evaluate("document.querySelector('form').requestSubmit()");
  await sleep(250);
  const alert = await evaluate("document.querySelector('[role=alert]')?.innerText || ''");
  assert(/not connected|not been connected|not connected yet/i.test(alert), `Missing honest setup error: ${alert}`);
  console.log("PASS unconfigured login rejects rather than simulates success");
  } else {
    // Do not send fake credentials or create accounts against a real Auth service.
    await navigate("/signup");
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate("document.body.innerText.includes('Database setup is needed') || !document.querySelector('form button').disabled")) break;
      await sleep(100);
    }
    const missingSchema = await evaluate("document.body.innerText.includes('Database setup is needed')");
    if (missingSchema) {
      assert(await evaluate("document.querySelector('form button').disabled"), "Signup should be blocked until the migration is applied");
      console.log("PASS missing database is explained and account creation is blocked");
    } else {
      assert(await evaluate("!document.querySelector('form button').disabled"), "Signup is blocked without explaining why");
      console.log("PASS connected signup form is available; no live account created");
    }
  }
  for (const width of [390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const route of ["/", "/signup", "/explore", "/communities", "/safety"]) {
      await navigate(route);
      const dimensions = await evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth})");
      assert(dimensions.scroll <= dimensions.width, `Horizontal overflow at ${width}px on ${route}: ${JSON.stringify(dimensions)}`);
    }
    console.log(`PASS responsive layout ${width}px`);
  }
  await navigate("/");
  await evaluate("document.querySelector('.mobile-nav a[aria-label=\"Explore\"]').click()");
  await sleep(150);
  assert(await evaluate("location.pathname === '/explore'"), "Mobile navigation did not work");
  console.log("PASS mobile navigation");
  assert.deepEqual(exceptions, [], "Uncaught browser exceptions");
  assert.deepEqual(failedRequests, [], "App requests returned server errors");
  console.log("All signed-out browser checks passed. Signed-in flows require a configured Supabase project.");
} finally {
  socket?.close();
  chrome.kill("SIGTERM");
  await sleep(300);
  await rm(temp, { recursive: true, force: true });
}

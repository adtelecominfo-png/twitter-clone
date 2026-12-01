import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

// Signed-out smoke tests via Chromium's DevTools protocol; no extra test packages.
const base = process.env.TEST_APP_URL || "http://localhost:80";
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
      const ready = await evaluate("document.readyState === 'complete' && document.querySelector('.feed-frame, .auth-page, .profile-recovery, a[aria-label=\"RUNSecrets home\"]') !== null").catch(() => false);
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
  await navigate("/explore?compose-check=1");
  assert(await evaluate("document.querySelector('.feed-frame .run-composer')===null"), "Guest feed contains an inline composer");
  await evaluate("document.querySelector('[aria-label=\"Create post\"]').click()");
  for(let attempt=0;attempt<30;attempt++) {
    if(await evaluate("location.pathname==='/login'"))break;
    await sleep(100);
  }
  assert(await evaluate("location.pathname==='/login' && new URLSearchParams(location.search).get('next')==='/explore?compose-check=1'"),"Guest post button did not preserve the return destination");
  console.log("PASS guest floating post button and return destination");
  for (const route of ["/settings", "/settings/privacy", "/settings/notifications", "/settings/accessibility", "/settings/verification", "/bookmarks", "/notifications"]) {
    await navigate(route);
    assert(await evaluate("location.pathname === '/login'"), `Private page not protected: ${route}`);
    console.log(`PASS guest guard ${route}`);
  }
  for (const route of ["/login", "/signup", "/reset-password"]) {
    await navigate(route);
    await evaluate(`(() => {
      const input = document.querySelector('input[type=password]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'visibility-test-only');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(80);
    await evaluate("document.querySelector('button[aria-label=\"Show password\"]').click()");
    assert(await evaluate("document.getElementById(document.querySelector('[aria-label=\"Hide password\"]').getAttribute('aria-controls')).type === 'text'"), `Reveal failed on ${route}`);
    await evaluate("document.querySelector('button[aria-label=\"Hide password\"]').click()");
    assert(await evaluate("document.querySelector('input[type=password]').value === 'visibility-test-only'"), `Toggle cleared password on ${route}`);
    console.log(`PASS show/hide password ${route}`);
  }
  await navigate("/auth/callback?error=access_denied");
  assert(await evaluate("document.querySelector('[role=alert]') !== null"), "Cancelled OAuth needs an understandable error");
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
      if (await evaluate("document.body.innerText.includes('Database setup is needed') || !document.querySelector('[data-auth-submit]').disabled")) break;
      await sleep(100);
    }
    const missingSchema = await evaluate("document.body.innerText.includes('Database setup is needed')");
    if (missingSchema) {
      assert(await evaluate("document.querySelector('[data-auth-submit]').disabled"), "Signup should be blocked until the migration is applied");
      console.log("PASS missing database is explained and account creation is blocked");
    } else {
      assert(await evaluate("!document.querySelector('[data-auth-submit]').disabled"), "Signup is blocked without explaining why");
      console.log("PASS connected signup form is available; no live account created");
    }
  }
  for (const width of [320, 390, 680, 768, 960, 1024, 1280, 1440, 1600]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    for (const route of ["/", "/signup", "/explore", "/communities", "/safety"]) {
      await navigate(route);
      const dimensions = await evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth})");
      assert(dimensions.scroll <= dimensions.width, `Horizontal overflow at ${width}px on ${route}: ${JSON.stringify(dimensions)}`);
      if (width >= 1440 && route === "/") {
        const wideLayout = await evaluate("(() => { const shell=document.querySelector('.shell-layout')?.getBoundingClientRect(); const feed=document.querySelector('.feed-frame')?.getBoundingClientRect(); const rail=document.querySelector('.right-rail'); return { shell:shell?.width || 0, feed:feed?.width || 0, railVisible:rail && getComputedStyle(rail).display !== 'none', viewport:document.documentElement.clientWidth }; })()");
        assert(wideLayout.shell >= wideLayout.viewport - 2, `The desktop shell does not fill the ${width}px viewport: ${JSON.stringify(wideLayout)}`);
        assert(wideLayout.feed >= wideLayout.viewport * 0.45, `The main feed is too narrow for a ${width}px screen: ${JSON.stringify(wideLayout)}`);
        assert(wideLayout.railVisible, `The available desktop side panel is hidden at ${width}px.`);
      }
    }
    console.log(`PASS responsive layout ${width}px`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await navigate("/");
  await evaluate("document.querySelector('.mobile-nav a[aria-label=\"Explore\"]').click()");
  await sleep(150);
  assert(await evaluate("location.pathname === '/explore'"), "Mobile navigation did not work");
  console.log("PASS mobile navigation");
  await evaluate("document.querySelector('.mobile-more summary').click()");
  assert(await evaluate("document.querySelector('.mobile-more').open"), "More menu did not open");
  const menuFits = await evaluate("(() => { const rect = document.querySelector('.more-menu').getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight; })()");
  assert(menuFits, "More menu extends outside the phone viewport");
  await evaluate("document.querySelector('.mobile-more a[href=\"/communities\"]').click()");
  await sleep(150);
  assert(await evaluate("location.pathname === '/communities' && !document.querySelector('.mobile-more').open"), "More destination failed to navigate and close");
  console.log("PASS secondary mobile destinations");
  assert.deepEqual(exceptions, [], "Uncaught browser exceptions");
  assert.deepEqual(failedRequests, [], "App requests returned server errors");
  console.log("All signed-out browser checks passed. Signed-in flows require a configured Supabase project.");
} finally {
  socket?.close();
  chrome.kill("SIGTERM");
  await sleep(300);
  await rm(temp, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function openPreviewBrowser(base) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "runsecrets-live-browser-"));
  const chrome = spawn(process.env.CHROMIUM_PATH || "chromium", [
    "--headless", "--no-sandbox", "--disable-dev-shm-usage",
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    "--remote-debugging-port=9224", `--user-data-dir=${directory}`, "about:blank",
  ], { stdio: "ignore" });
  let socket;
  const pending = new Map();
  const exceptions = [];
  const serverErrors = [];
  let counter = 0;
  async function close() {
    socket?.close();
    chrome.kill("SIGTERM");
    await sleep(300);
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
  try {
    let target;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        target = await (await fetch("http://127.0.0.1:9224/json/new?about:blank", { method: "PUT" })).json();
        break;
      } catch { await sleep(100); }
    }
    assert(target?.webSocketDebuggerUrl, "Live-test browser did not become ready");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push("Uncaught browser exception");
      if (message.method === "Network.responseReceived" && message.params.response.status >= 500) {
        serverErrors.push(message.params.response.status);
      }
      if (!pending.has(message.id)) return;
      const { resolve, reject, timeout } = pending.get(message.id);
      clearTimeout(timeout);
      pending.delete(message.id);
      if (message.error) reject(new Error("Browser command failed"));
      else resolve(message.result);
    };
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++counter;
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Browser command timed out: ${method}`));
        }, 15_000);
        pending.set(id, { resolve, reject, timeout });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error("Browser expression failed");
      return result.result.value;
    }
    async function waitFor(expression, label) {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate(expression).catch(() => false)) return;
        await sleep(100);
      }
      throw new Error(`Browser check timed out: ${label}`);
    }
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    return {
      send, evaluate, waitFor, close, exceptions, serverErrors,
      async navigate(route) {
        await send("Page.navigate", { url: `${base}${route}` });
        await waitFor("document.readyState === 'complete' && document.querySelector('.feed-frame, .auth-page, .auth-screen, .profile-recovery, a[aria-label=\"RUNSecrets home\"]') !== null", "page render");
      },
      async fill(selector, value) {
        await evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
          element.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await sleep(80);
      },
      async setFileInputFiles(selector, files) {
        await send("DOM.enable");
        const { root } = await send("DOM.getDocument", { depth: -1 });
        const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
        assert(nodeId, `File input not found: ${selector}`);
        await send("DOM.setFileInputFiles", {
          nodeId,
          files: Array.isArray(files) ? files : [files],
        });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

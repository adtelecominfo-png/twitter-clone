import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser, sleep } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live comment test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live comment tests cannot run.");
const keys = await setupResponse.json();
const operatorKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(operatorKey, "No operator key is available for temporary account cleanup.");
const service = createClient(url, operatorKey, options);
const students = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || "service error"}).`);
  return result.data;
}

try {
  for (let index = 0; index < 2; index++) {
    const email = `runsecrets-comments-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary reply verification" },
    }), "Create temporary comment account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary comment account");
    students.push({ id: user.id, email, password, client });
  }

  const [a, b] = students;
  const post = checked(await a.client.from("posts").insert({
    author_id: a.id, body: `Temporary comment editing verification ${randomUUID()}`,
  }).select("id").single(), "Create comment-test post");
  const original = `Temporary editable reply ${randomUUID()}`;
  const comment = checked(await a.client.from("comments").insert({
    post_id: post.id, author_id: a.id, body: original,
  }).select("id").single(), "Create comment to edit");
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", a.email);
  await browser.fill("input[type=password]", a.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in feed");

  await browser.navigate(`/post/${post.id}`);
  await browser.waitFor(`document.querySelector('#comment-${comment.id} [data-comment-edit="${comment.id}"]') !== null`, "own-comment edit action");
  await browser.evaluate(`document.querySelector('#comment-${comment.id} [data-comment-edit="${comment.id}"]').click()`);
  const input = `#comment-${comment.id} [data-comment-edit-input="${comment.id}"]`;
  await browser.waitFor(`document.querySelector(${JSON.stringify(input)}) !== null`, "comment edit form");
  const updated = `Updated reply ${randomUUID()}`;
  await browser.fill(input, updated);
  await browser.evaluate(`document.querySelector('[data-comment-edit-save="${comment.id}"]').click()`);
  await browser.waitFor(`document.querySelector('#comment-${comment.id} [data-testid="comment-edited-status"]') !== null`, "saved comment edit status");
  assert.equal(await browser.evaluate(`document.querySelector('#comment-${comment.id} p')?.textContent`), updated);
  const saved = checked(await a.client.from("comments").select("body,edited_at,reply_count").eq("id", comment.id).single(), "Verify saved edit");
  assert.equal(saved.body, updated);
  assert(saved.edited_at, "The server did not set the edit timestamp.");
  assert.equal(saved.reply_count, 0, "Editing a comment changed its thread count.");

  const foreignEdit = checked(await b.client.from("comments").update({ body: "Another student edited this" })
    .eq("id", comment.id).select("id"), "Cross-account edit check");
  assert.equal(foreignEdit.length, 0, "Another student could edit the reply.");
  const forgedTimestamp = await b.client.from("comments").update({ edited_at: new Date().toISOString() }).eq("id", comment.id);
  assert.equal(forgedTimestamp.error?.code, "42501", "A student could supply the edit timestamp.");
  const personalInfo = await a.client.from("comments").update({ body: "Email me at student@example.invalid" }).eq("id", comment.id);
  assert.equal(personalInfo.error?.code, "P0001", "Edited comments bypassed the contact-information guard.");

  const directory = "generated-artifacts/responsive-audit/comment-editing";
  await mkdir(directory, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await browser.waitFor(`document.querySelector('#comment-${comment.id} [data-comment-edit="${comment.id}"]') !== null`, "comment thread at responsive width");
    await browser.evaluate(`document.querySelector('#comment-${comment.id} [data-comment-edit="${comment.id}"]').click()`);
    await browser.waitFor(`document.querySelector('#comment-${comment.id} [data-comment-edit-input="${comment.id}"]') !== null`, "responsive comment edit form");
    await browser.evaluate(`document.querySelector('#comment-${comment.id} [data-comment-edit-input="${comment.id}"]').scrollIntoView({block:'center'})`);
    await sleep(350);
    const layout = await browser.evaluate(`(() => {
      const editor=document.querySelector('#comment-${comment.id} form');
      const field=editor?.querySelector('textarea');
      const save=editor?.querySelector('[data-comment-edit-save]');
      const fab=document.querySelector('.floating-compose');
      const fieldRect=field?.getBoundingClientRect(), saveRect=save?.getBoundingClientRect(), fabRect=fab?.getBoundingClientRect();
      const saveOverlap=Boolean(saveRect && fabRect && saveRect.left<fabRect.right && saveRect.right>fabRect.left && saveRect.top<fabRect.bottom && saveRect.bottom>fabRect.top);
      return {
        fits:document.documentElement.scrollWidth<=innerWidth && Boolean(fieldRect && fieldRect.left>=0 && fieldRect.right<=innerWidth),
        controlsClear:innerWidth>900 || !saveOverlap,
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
        editWidth:fieldRect?.width || 0,saveOverlap
      };
    })()`);
    assert(layout.fits && layout.controlsClear, `The comment editor does not fit at ${width}px: ${JSON.stringify(layout)}.`);
    const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
    await writeFile(`${directory}/${width}-comment-edit.jpg`, Buffer.from(data, "base64"));
    await browser.evaluate(`document.querySelector('#comment-${comment.id} form button[type="button"]').click()`);
  }

  assert.equal(browser.exceptions.length, 0, "Comment editing produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Comment editing returned a server error.");
  console.log("PASS owner-only reply edits, server timestamps, contact-data guard, and responsive edit forms.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(students.map((student) => student.client.auth.signOut().catch(() => {})));
  for (const student of students) {
    const result = await service.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (students.length) {
    const remaining = await service.from("profiles").select("id").in("id", students.map((student) => student.id));
    if (remaining.error || remaining.data?.length) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Comment-test cleanup needs attention; temporary accounts may remain.");
  console.log("Removed temporary students and their comment-test data.");
}

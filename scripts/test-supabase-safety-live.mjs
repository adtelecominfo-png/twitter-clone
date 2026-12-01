import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live safety test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, publicKey, options);
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live safety tests cannot run.");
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
    const email = `runsecrets-safety-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary safety verification" },
    }), "Create temporary account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary account");
    students.push({ id: user.id, email, password, client });
  }

  const [a, b] = students;
  const profiles = checked(await admin.from("profiles").select("id,username").in("id", [a.id, b.id]), "Read temporary public profiles");
  const profileA = profiles.find((profile) => profile.id === a.id);
  const profileB = profiles.find((profile) => profile.id === b.id);
  assert(profileA && profileB, "Temporary anonymous profiles were not created.");

  const aPost = checked(await a.client.from("posts").insert({
    author_id: a.id, body: `Temporary safety owner post ${randomUUID()}`,
  }).select("id").single(), "Create owner post");
  const bPost = checked(await b.client.from("posts").insert({
    author_id: b.id, body: `Temporary safety target post ${randomUUID()}`,
  }).select("id").single(), "Create target post");
  const reply = checked(await b.client.from("comments").insert({
    post_id: aPost.id, author_id: b.id, body: "Temporary reply filtered by mute.",
  }).select("id").single(), "Create target reply");
  checked(await a.client.from("follows").insert({ follower_id: a.id, following_id: b.id }), "Create follow link");
  checked(await b.client.from("follows").insert({ follower_id: b.id, following_id: a.id }), "Create reverse follow link");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "login form");
  await browser.fill("input[type=email]", a.email);
  await browser.fill("input[type=password]", a.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in feed");

  await browser.navigate(`/profile/${profileB.username}`);
  await browser.waitFor("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]') !== null", "mute control");
  await browser.evaluate("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]').click()");
  await browser.waitFor("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]')?.textContent.includes('Unmute')", "mute saved");
  assert.equal(checked(await a.client.from("posts").select("id").eq("id", bPost.id), "Muted feed visibility").length, 0);
  assert.equal(checked(await a.client.from("comments").select("id").eq("id", reply.id), "Muted reply visibility").length, 0);
  assert.equal(checked(await b.client.from("comments").select("id").eq("id", reply.id), "Own reply visibility").length, 1);
  assert.equal(checked(await admin.from("posts").select("id").eq("id", bPost.id), "Other viewer post visibility").length, 1);

  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "muted account list row");
  if (process.env.RUN_RESPONSIVE_AUDIT) {
    const dir = "generated-artifacts/responsive-audit/safety-controls";
    await mkdir(dir, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
      await browser.navigate("/settings/privacy");
      await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "muted safety list at responsive width");
      const layout = await browser.evaluate(`(() => {
        const row=document.querySelector('[data-testid="row-muted-account-${b.id}"]');
        const button=row?.querySelector('button'), rect=button?.getBoundingClientRect();
        return {
          fits:document.documentElement.scrollWidth<=innerWidth && Boolean(rect && rect.left>=0 && rect.right<=innerWidth && rect.height>=40),
          width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
          buttonHeight:rect?.height || 0,buttonLeft:rect?.left || 0,buttonRight:rect?.right || 0
        };
      })()`);
      assert(layout.fits, `The populated privacy safety list does not fit at ${width}px: ${JSON.stringify(layout)}.`);
      await browser.evaluate(`document.querySelector('[data-testid="row-muted-account-${b.id}"]').scrollIntoView({block:'center',behavior:'instant'})`);
      await browser.waitFor(`(() => { const bounds=document.querySelector('[data-testid="row-muted-account-${b.id}"]').getBoundingClientRect(); return bounds.top>=0 && bounds.bottom<=innerHeight; })()`, "muted account row visible in the viewport");
      await new Promise((resolve) => setTimeout(resolve, 150));
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${dir}/${width}-privacy-lists.jpg`, Buffer.from(data, "base64"));
    }
  }
  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "unmute list row");
  await browser.evaluate(`document.querySelector('[data-testid="button-unmute-${b.id}"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') === null`, "unmuted account removed");
  assert.equal(checked(await a.client.from("user_mutes").select("muted_id").eq("muted_id", b.id), "Unmute persistence").length, 0);

  checked(await a.client.from("account_preferences").insert({ user_id: a.id, private_account: true }), "Protect temporary owner account");
  checked(await b.client.from("follows").delete().eq("follower_id", b.id).eq("following_id", a.id), "Prepare pending follow request");
  const request = checked(await b.client.from("follow_requests")
    .insert({ requester_id: b.id, target_id: a.id }).select("id").single(), "Create pending follow request");
  assert(request.id, "Temporary follow request was not created.");

  await browser.navigate(`/profile/${profileB.username}`);
  await browser.waitFor("document.querySelector('[data-testid=\"button-block-profile\"]') !== null", "block control");
  await browser.evaluate("window.confirm=()=>true;document.querySelector('[data-testid=\"button-block-profile\"]').click()");
  await browser.waitFor("location.pathname==='/'", "blocked profile returns to feed");
  assert.equal(checked(await a.client.rpc("is_blocked_between", { target_profile_id: b.id }), "Block as owner"), true);
  assert.equal(checked(await b.client.rpc("is_blocked_between", { target_profile_id: a.id }), "Block as target"), true);
  assert.equal(checked(await a.client.from("follows").select("follower_id").eq("follower_id", a.id).eq("following_id", b.id), "Block removes outgoing follow").length, 0);
  assert.equal(checked(await b.client.from("follows").select("follower_id").eq("follower_id", b.id).eq("following_id", a.id), "Block removes reverse follow").length, 0);
  assert.equal(checked(await b.client.from("follow_requests").select("id").eq("id", request.id), "Block removes follow request").length, 0);
  assert.equal(checked(await a.client.from("posts").select("id").eq("id", bPost.id), "Blocked feed visibility").length, 0);

  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-blocked-account-${b.id}"]') !== null`, "blocked account list row");
  await browser.evaluate(`document.querySelector('[data-testid="button-unblock-${b.id}"]').click()`);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const blocksAfterUnblock = checked(await a.client.rpc("my_safety_list", { relationship_kind: "blocked" }), "Unblock persistence");
  const unblockUi = await browser.evaluate(`(() => ({
    rowVisible:Boolean(document.querySelector('[data-testid="row-blocked-account-${b.id}"]')),
    error:document.querySelector('[data-testid="section-blocked-accounts"] [role="alert"]')?.textContent || ''
  }))()`);
  if (blocksAfterUnblock.length || unblockUi.rowVisible) {
    throw new Error(`Unblock verification failed (database still blocked=${blocksAfterUnblock.length > 0}, row still visible=${unblockUi.rowVisible}, message=${unblockUi.error || "none"}).`);
  }
  assert.equal(browser.exceptions.length, 0, "Safety UI produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Safety UI returned a server error.");
  console.log("PASS live mute/block profile controls, feed filtering, private lists, relationship cleanup, and unblock.");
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
  if (cleanupFailed) throw new Error("Safety-test cleanup needs attention; temporary accounts may remain.");
  console.log("Removed temporary student accounts and their safety-test data.");
}

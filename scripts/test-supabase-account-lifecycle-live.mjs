import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { openPreviewBrowser } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live account-lifecycle test configuration is incomplete.");

const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "An operator key is unavailable; live account-lifecycle tests cannot run.");
const keys = await keyResponse.json();
const serviceKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(serviceKey, "No operator key is available for temporary account setup.");

const authOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(url, serviceKey, authOptions);
const guest = createClient(url, publicKey, authOptions);
const accounts = [];
const uploads = [];
let browser;
let accountDeleted = false;
let staffAccountProtected = false;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || result.error.status || "service error"}).`);
  return result.data;
}

async function createTemporaryAccount(label) {
  const email = `runsecrets-lifecycle-${label}-${randomUUID()}@example.invalid`;
  const password = `Aa1!${randomBytes(24).toString("base64url")}`;
  const { user } = checked(await service.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { school: "Temporary account lifecycle test" },
  }), "Create temporary account");
  const client = createClient(url, publicKey, authOptions);
  checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary account");
  const account = { id: user.id, email, password, client };
  accounts.push(account);
  return account;
}

async function upload(bucket, path) {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  checked(await service.storage.from(bucket).upload(path, png, { contentType: "image/png" }), `Upload temporary ${bucket} file`);
  uploads.push({ bucket, path });
}

try {
  const unauthenticatedCall = await guest.functions.invoke("delete-account", {
    body: { confirmation: "DELETE" },
  });
  assert(unauthenticatedCall.error, "The deletion function accepted a request without a student session");
  if (unauthenticatedCall.error.context instanceof Response) {
    assert.equal(unauthenticatedCall.error.context.status, 401);
  }
  console.log("PASS deletion endpoint requires an authenticated student session");

  const student = await createTemporaryAccount("student");
  const secondSession = createClient(url, publicKey, authOptions);
  checked(await secondSession.auth.signInWithPassword({ email: student.email, password: student.password }), "Create second student session");
  const thirdSession = createClient(url, publicKey, authOptions);
  checked(await thirdSession.auth.signInWithPassword({ email: student.email, password: student.password }), "Create third student session");

  checked(await student.client.auth.signOut({ scope: "local" }), "Sign out current device");
  assert.equal((await student.client.auth.getSession()).data.session, null, "Local sign-out retained this device's session");
  checked(await secondSession.auth.refreshSession(), "Preserve other session after local sign-out");
  checked(await secondSession.auth.signOut({ scope: "others" }), "Sign out other devices");
  const revokedSession = await thirdSession.auth.refreshSession();
  assert(revokedSession.error, "Signing out other devices did not revoke the other refresh session");
  assert((await secondSession.auth.getSession()).data.session, "Signing out other devices also removed this device");
  student.client = secondSession;
  console.log("PASS current-device and other-device session scopes");

  checked(await service.from("account_preferences").upsert({
    user_id: student.id, private_account: true,
  }), "Enable protected media for the temporary account");
  const regularPost = checked(await student.client.from("posts").insert({
    author_id: student.id, body: `Temporary account removal ${randomUUID()}`,
  }).select("id").single(), "Create temporary student post");
  await upload("post-media", `${student.id}/${randomUUID()}.png`);
  await upload("protected-post-media", `${student.id}/${randomUUID()}.png`);
  await upload("story-media", `${student.id}/${randomUUID()}.png`);

  const communityId = checked(await student.client.rpc("create_community", {
    community_name: "Temporary removal community",
    community_slug: `remove-${randomUUID().slice(0, 12)}`,
    community_description: "Temporary live-test content.",
    community_rules: "",
  }), "Create temporary community");
  const otherStudent = await createTemporaryAccount("other");
  checked(await service.from("community_members").insert({
    community_id: communityId, user_id: otherStudent.id,
  }), "Add second student to temporary community");
  const otherPost = checked(await otherStudent.client.from("posts").insert({
    author_id: otherStudent.id,
    community_id: communityId,
    body: `Keep this other student's post ${randomUUID()}`,
  }).select("id").single(), "Create another student's community post");
  checked(await service.from("account_preferences").update({ private_account: false }).eq("user_id", student.id), "Restore public account preference");
  const messageRequest = checked(await student.client.rpc("request_private_message", {
    target_user_id: otherStudent.id,
    first_message: `Temporary private conversation ${randomUUID()}`,
  }), "Create private conversation for media cleanup");
  const conversationId = checked(await otherStudent.client.rpc("respond_private_message_request", {
    target_request_id: messageRequest.request_id,
    accept_request: true,
  }), "Accept private conversation for media cleanup");
  const privateMessageFile = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  for (const account of [student, otherStudent]) {
    const path = `${conversationId}/${account.id}/${randomUUID()}.png`;
    checked(await account.client.storage.from("private-message-media").upload(path, privateMessageFile, {
      contentType: "image/png",
    }), "Upload private message media for account-deletion cleanup");
    checked(await account.client.rpc("send_private_message_with_attachment", {
      target_conversation_id: conversationId,
      message_body: "Temporary media cleanup check",
      target_attachment_path: path,
      target_attachment_kind: "photo",
      target_reply_id: null,
    }), "Send private message media for account-deletion cleanup");
    uploads.push({ bucket: "private-message-media", path });
  }
  const studentPostWithReply = checked(await student.client.from("posts").insert({
    author_id: student.id, body: `Temporary post with a reply ${randomUUID()}`,
  }).select("id").single(), "Create temporary post with reply");
  checked(await otherStudent.client.from("comments").insert({
    post_id: studentPostWithReply.id, author_id: otherStudent.id,
    body: "Temporary reply attached to the account being deleted.",
  }), "Create reply by another student");
  await upload("private-community-media", `${communityId}/${student.id}/${randomUUID()}.png`);

  const invalidConfirmation = await student.client.functions.invoke("delete-account", {
    body: { confirmation: "DELETE LATER" },
  });
  assert(invalidConfirmation.error, "The deletion function accepted the wrong confirmation phrase");
  if (invalidConfirmation.error.context instanceof Response) {
    assert.equal(invalidConfirmation.error.context.status, 400);
  }
  assert((await service.auth.admin.getUserById(student.id)).data.user, "Bad confirmation deleted the account");
  console.log("PASS deletion requires exact confirmation");

  const staff = await createTemporaryAccount("staff");
  checked(await service.from("moderators").insert({ user_id: staff.id, role: "moderator" }), "Set up temporary moderator");
  const staffDelete = await staff.client.functions.invoke("delete-account", {
    body: { confirmation: "DELETE" },
  });
  assert(staffDelete.error, "A staff account used the student self-deletion flow");
  if (staffDelete.error.context instanceof Response) assert.equal(staffDelete.error.context.status, 403);
  assert((await service.auth.admin.getUserById(staff.id)).data.user, "Staff access guard deleted its test account");
  staffAccountProtected = true;
  await service.from("moderators").delete().eq("user_id", staff.id);
  console.log("PASS staff accounts are protected from student self-deletion");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "student login form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in student feed");
  await browser.navigate("/settings");
  await browser.waitFor("document.querySelector('[data-testid=\"session-controls\"] button') !== null", "session controls");
  await browser.evaluate(`(() => {
    const button = [...document.querySelectorAll('[data-testid="session-controls"] button')]
      .find((item) => item.innerText.includes("Sign out other devices"));
    button?.click();
  })()`);
  await browser.waitFor("document.querySelector('[data-testid=\"session-controls\"]')?.innerText.includes('Other sessions were signed out')", "other-session success message");
  const browserRevocation = await secondSession.auth.refreshSession();
  assert(browserRevocation.error, "The settings control did not revoke the other session");

  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width, height: 844, deviceScaleFactor: 1, mobile: width <= 680,
    });
    await browser.navigate("/settings");
    await browser.waitFor("document.querySelector('[data-testid=\"account-deletion\"] input') !== null", `account controls at ${width}px`);
    const layout = await browser.evaluate(`(() => {
      const panel=document.querySelector('[data-testid="account-deletion"]');
      const sessions=document.querySelector('[data-testid="session-controls"]');
      const submit=panel?.querySelector('button[type=submit]');
      const p=panel?.getBoundingClientRect(), s=sessions?.getBoundingClientRect(), b=submit?.getBoundingClientRect();
      return {
        fits:document.documentElement.scrollWidth<=innerWidth
          && Boolean(p && s && b && p.left>=0 && p.right<=innerWidth && s.left>=0 && s.right<=innerWidth && b.left>=0 && b.right<=innerWidth),
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      };
    })()`);
    assert(layout.fits, `Account controls do not fit at ${width}px: ${JSON.stringify(layout)}.`);
    if (process.env.RUN_RESPONSIVE_AUDIT) {
      await browser.evaluate("document.querySelector('[data-testid=\"account-deletion\"]').scrollIntoView({block:'center',behavior:'instant'})");
      await browser.waitFor("(() => { const box=document.querySelector('[data-testid=\"account-deletion\"]').getBoundingClientRect(); return box.top>=0 && box.bottom<=innerHeight; })()", "delete panel visible for screenshot");
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
      const directory = `generated-artifacts/responsive-audit/${process.env.RUN_RESPONSIVE_AUDIT}`;
      await mkdir(directory, { recursive: true });
      await writeFile(`${directory}/${width}-account-controls.jpg`, Buffer.from(data, "base64"));
    }
  }
  console.log("PASS session and deletion controls fit at 320, 390, 768 and 1280px");
  await browser.fill("#delete-account-confirmation", "delete");
  const disabledForLowercase = await browser.evaluate(
    "document.querySelector('[data-testid=\"account-deletion\"] button[type=submit]')?.disabled",
  );
  assert(disabledForLowercase, "The delete button accepted a non-exact confirmation");
  await browser.fill("#delete-account-confirmation", "DELETE");
  await browser.evaluate("document.querySelector('[data-testid=\"account-deletion\"] form').requestSubmit()");
  await browser.waitFor(
    "location.pathname === '/account-deleted' && document.querySelector('[data-testid=\"account-deleted-confirmation\"]') !== null",
    "account deletion completion page",
  );

  const missingAuthUser = await service.auth.admin.getUserById(student.id);
  assert(missingAuthUser.error, "The account still exists in Supabase Auth after deletion");
  const deletedProfile = checked(await service.from("profiles").select("id").eq("id", student.id).maybeSingle(), "Check deleted profile");
  assert.equal(deletedProfile, null, "The student's profile remained after account deletion");
  const deletedPosts = checked(await service.from("posts").select("id").eq("author_id", student.id), "Check deleted posts");
  assert.equal(deletedPosts.length, 0, "The student's posts remained after account deletion");
  const preservedPost = checked(await service.from("posts").select("id").eq("id", otherPost.id).maybeSingle(), "Check another student's community post");
  assert.equal(preservedPost?.id, otherPost.id, "Deleting the community creator removed another student's post");
  const preservedCommunity = checked(await service.from("communities")
    .select("id,created_by").eq("id", communityId).maybeSingle(), "Check preserved community");
  assert.equal(preservedCommunity?.created_by, null, "Community ownership still points to the deleted profile");
  for (const { bucket, path } of uploads) {
    const parent = path.split("/").slice(0, -1).join("/");
    const remaining = checked(await service.storage.from(bucket).list(parent), `Check removed file in ${bucket}`);
    assert(!remaining.some((file) => file.name === path.split("/").at(-1)), `A deleted account file remained in ${bucket}`);
  }
  accountDeleted = true;
  console.log("PASS signed-in account deletion, content and media removal, and preservation of another student's community post");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(accounts.map((account) => account.client.removeAllChannels()));
  for (const { bucket, path } of uploads) {
    const { error } = await service.storage.from(bucket).remove([path]);
    if (error && !accountDeleted) cleanupFailed = true;
  }
  for (const account of accounts) {
    if (account.id === accounts[0]?.id && accountDeleted) continue;
    const { error } = await service.from("moderators").delete().eq("user_id", account.id);
    if (error) cleanupFailed = true;
    const { error: deleteError } = await service.auth.admin.deleteUser(account.id);
    if (deleteError) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Account-lifecycle test cleanup was incomplete; inspect the temporary test records before rerunning.");
}

assert(staffAccountProtected, "The staff self-deletion safeguard was not tested");

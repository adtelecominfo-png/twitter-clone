import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser } from "./lib/preview-browser.mjs";
import { captureResponsiveAudit, captureGuestResponsiveAudit } from "./lib/responsive-audit.mjs";
import { checkCommentThreads } from "./lib/comment-thread-checks.mjs";
import { checkComposeDialog } from "./lib/compose-dialog-checks.mjs";
import { checkReferenceLayout } from "./lib/reference-layout-checks.mjs";

// Explicitly opt in: creates two confirmed test accounts without sending mail,
// exercises the configured project, and removes every test account and upload.
if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}
const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live test configuration is incomplete");
const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "An operator key is unavailable; live account tests cannot run");
const keys = await keyResponse.json();
const operatorKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(operatorKey, "No operator key is available for temporary account cleanup");
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, operatorKey, options);
const guest = createClient(url, publicKey, options);
const students = [];
const reservedHandles = [];
const uploads = [];
const protectedUploads = [];
const timers = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || result.error.status || "service error"}): ${result.error.message}`);
  return result.data;
}
const pass = (label) => console.log(`PASS ${label}`);

try {
  for (let index = 0; index < 2; index++) {
    const email = `runsecrets-check-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary setup verification" },
    }), "Create temporary account");
    students.push({ id: user.id, email, password, client: createClient(url, publicKey, options) });
    checked(await students[index].client.auth.signInWithPassword({ email, password }), "Email/password login");
  }
  const [a, b] = students;
  const profiles = checked(await guest.from("profiles").select("*").in("id", students.map((student) => student.id)), "Read public profiles");
  assert.equal(profiles.length, 2, "Signup did not create both anonymous identities");
  assert(profiles.every((profile) => /^[a-z]+_[a-z0-9]{4}$/.test(profile.username)), "Short anonymous handles were not generated");
  assert(profiles.every((profile) => !profile.username.includes(profile.id.replaceAll("-", ""))), "Handle exposes the account ID");
  assert(profiles.every((profile) => !("email" in profile) && !("phone" in profile)), "Public profile includes private contact fields");
  pass("real Auth login and generated public identities without exposed contact fields");
  assert((await b.client.rpc("change_student_handle", {
    requested_handle: profiles.find((profile) => profile.id === a.id).username,
  })).error, "Another student claimed an existing handle");
  assert((await b.client.from("profiles").update({ username: "direct_edit" }).eq("id", b.id)).error,
    "A student changed their handle outside the protected RPC");
  pass("student handles reject cross-account claims and direct database edits");

  const body = `Temporary RUNSecrets setup verification ${randomUUID()}`;
  const post = checked(await a.client.from("posts").insert({ author_id: a.id, body }).select("id").single(), "Publish post");
  const postFields = "id,body,author:profiles!posts_author_id_fkey(id,username),likes(user_id),bookmarks(user_id),reposts(user_id),comments(id,body,author:profiles!comments_author_id_fkey(id,username))";
  checked(await guest.from("posts").select(postFields).eq("id", post.id).single(), "Public feed relations");
  const impersonation = await b.client.from("posts").insert({ author_id: a.id, body: "This must be rejected" });
  assert(impersonation.error, "Another student could impersonate the author");
  const deleted = checked(await b.client.from("posts").delete().eq("id", post.id).select("id"), "Foreign delete check");
  assert.equal(deleted.length, 0, "Another student could delete the post");
  const edits = checked(await b.client.from("profiles").update({ bio: "This must be rejected" }).eq("id", a.id).select("id"), "Foreign profile edit check");
  assert.equal(edits.length, 0, "Another student could edit a profile");
  pass("public feed relations and cross-account edit/delete protection");

  let receiveNotification;
  const notification = new Promise((resolve, reject) => {
    receiveNotification = resolve;
    timers.push(setTimeout(() => reject(new Error("Realtime notification did not arrive")), 25_000));
  });
  // Attach a handler immediately, even if a preceding request fails.
  notification.catch(() => {});
  const channel = a.client.channel(`setup-check-${randomUUID()}`).on("postgres_changes", {
    event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${a.id}`,
  }, (payload) => { if (payload.new.post_id === post.id) receiveNotification(); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Realtime subscription did not connect")), 15_000);
    timers.push(timer);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") { clearTimeout(timer); resolve(); }
      if (status === "CHANNEL_ERROR") { clearTimeout(timer); reject(new Error("Realtime subscription failed")); }
    });
  });
  checked(await b.client.from("likes").insert({ post_id: post.id, user_id: b.id }), "Like post");
  await notification;
  checked(await b.client.from("comments").insert({ post_id: post.id, author_id: b.id, body: "Temporary reply verification" }), "Reply");
  checked(await b.client.from("reposts").insert({ post_id: post.id, user_id: b.id }), "Repost");
  for (const student of students) checked(await student.client.from("bookmarks").insert({ post_id: post.id, user_id: student.id }), "Bookmark");
  const saved = checked(await a.client.from("bookmarks").select("user_id").eq("post_id", post.id), "Read own bookmarks");
  assert(saved.length === 1 && saved[0].user_id === a.id, "Another student's bookmarks were visible");
  assert.equal(checked(await guest.from("bookmarks").select("user_id").eq("post_id", post.id), "Guest bookmarks").length, 0);
  checked(await b.client.from("reports").insert({ post_id: post.id, reporter_id: b.id, reason: "Temporary access-rule verification" }), "Report");
  assert.equal(checked(await a.client.from("reports").select("id").eq("post_id", post.id), "Author report privacy").length, 0);
  const ownNotifications = checked(await a.client.from("notifications").select("id,recipient_id").eq("post_id", post.id), "Read notifications");
  assert(ownNotifications.length >= 3 && ownNotifications.every((item) => item.recipient_id === a.id));
  assert.equal(checked(await b.client.from("notifications").select("id").eq("post_id", post.id), "Notification isolation").length, 0);
  pass("likes, replies, reposts, follows, private bookmarks/reports/notifications and realtime delivery");

  checked(await a.client.from("account_preferences").insert({
    user_id: a.id, private_account: true,
  }), "Protect account");
  assert.equal(checked(await b.client.from("account_preferences").select("user_id").eq("user_id", a.id), "Foreign preference access").length, 0);
  assert.equal(checked(await b.client.from("posts").select("id").eq("author_id", a.id), "Unapproved protected feed").length, 0);
  assert.equal(checked(await guest.from("posts").select("id").eq("author_id", a.id), "Guest protected feed").length, 0);
  assert.equal(checked(await b.client.from("follows").select("follower_id").eq("following_id", a.id), "Hidden protected followers").length, 0);
  assert.equal(checked(await guest.from("follows").select("follower_id").eq("following_id", a.id), "Guest protected followers").length, 0);
  assert.equal(checked(await guest.rpc("is_private_account", { target_profile_id: a.id }), "Public privacy status"), true);
  const privateMediaPath = `${a.id}/${randomUUID()}.png`;
  protectedUploads.push(privateMediaPath);
  const privateImage = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=", "base64");
  checked(await a.client.storage.from("protected-post-media").upload(privateMediaPath, privateImage, { contentType: "image/png" }), "Upload protected media");
  const privatePost = checked(await a.client.from("posts").insert({
    author_id: a.id, body: "Temporary private media test.", media_path: privateMediaPath,
  }).select("id").single(), "Publish protected media post");
  assert.equal(checked(await b.client.from("posts").select("id").eq("id", privatePost.id), "Unapproved private post").length, 0);
  assert.equal(checked(await b.client.from("comments").select("id").eq("post_id", privatePost.id), "Unapproved private replies").length, 0);
  assert((await b.client.from("follows").insert({ follower_id: b.id, following_id: a.id })).error,
    "A student directly followed a protected account without approval");
  assert((await b.client.from("likes").insert({ post_id: privatePost.id, user_id: b.id })).error,
    "A student interacted with a protected post without approval");
  assert((await b.client.from("comments").insert({ post_id: privatePost.id, author_id: b.id, body: "Unauthorized reply" })).error,
    "A student replied to a protected post without approval");
  assert((await b.client.from("reposts").insert({ post_id: privatePost.id, user_id: b.id })).error,
    "A student reposted protected content without approval");
  assert((await b.client.from("bookmarks").insert({ post_id: privatePost.id, user_id: b.id })).error,
    "A student saved a protected post without approval");
  assert((await b.client.storage.from("protected-post-media").createSignedUrl(privateMediaPath, 60)).error,
    "An unapproved student could sign protected media");
  const request = checked(await b.client.from("follow_requests")
    .insert({ requester_id: b.id, target_id: a.id }).select("id").single(), "Create follow request");
  assert.equal(checked(await a.client.from("follow_requests").select("id").eq("id", request.id), "Read incoming request").length, 1);
  assert.equal(checked(await a.client.from("notifications").select("id").eq("kind", "follow_request"), "Follow-request notification").length, 1);
  assert((await b.client.rpc("respond_to_follow_request", { request_id: request.id, accept_request: true })).error,
    "Requester could approve their own follow request");
  pass("protected posts and media stay hidden until the account owner approves a follow");

  const image = privateImage;
  const ownPath = `${a.id}/${randomUUID()}.png`;
  const forbiddenPath = `${a.id}/${randomUUID()}.png`;
  protectedUploads.push(ownPath, forbiddenPath);
  checked(await a.client.storage.from("protected-post-media").upload(ownPath, image, { contentType: "image/png" }), "Own protected image upload");
  assert((await b.client.storage.from("protected-post-media").upload(forbiddenPath, image, { contentType: "image/png" })).error, "Another student could upload to a foreign folder");
  const circles = checked(await guest.from("communities").select("id").limit(1), "Read campus circles");
  assert(circles.length, "Initial circles were not created");
  checked(await a.client.from("community_members").insert({ community_id: circles[0].id, user_id: a.id }), "Join circle");
  checked(await a.client.from("community_members").delete().eq("community_id", circles[0].id).eq("user_id", a.id), "Leave circle");
  pass("image upload ownership and community membership");

  const base = process.env.TEST_APP_URL || `https://${process.env.REPLIT_DEV_DOMAIN}`;
  browser = await openPreviewBrowser(base);
  const firstProfile = profiles.find((profile) => profile.id === a.id);
  const legacyHandle = firstProfile.username.split("_")[0] + "_" + a.id.replaceAll("-", "");
  await browser.navigate(`/profile/${legacyHandle}`);
  await browser.waitFor(`document.querySelector('.profile-full-handle')?.textContent.includes(${JSON.stringify(firstProfile.username)})`, "old profile URL resolving to the short handle");
  pass("previously shared profile URLs still resolve to the shortened public handle");
  if (process.env.RUN_RESPONSIVE_AUDIT && !process.env.RUN_RESPONSIVE_STATES_ONLY) {
    await captureGuestResponsiveAudit(browser, process.env.RUN_RESPONSIVE_AUDIT);
  }
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "login form");
  await browser.fill("input[type=email]", a.email);
  await browser.fill("input[type=password]", a.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in feed");
  await browser.navigate("/settings/privacy");
  await browser.waitFor("document.querySelector('button[role=switch][aria-label=\"Protect my posts\"]') !== null", "protected account settings");
  await browser.waitFor("document.querySelector('.follow-request-row') !== null", "incoming follow request");
  await browser.evaluate("document.querySelector('.follow-request-action.approve').click()");
  await browser.waitFor("document.querySelector('.follow-request-row') === null", "approved follow request");
  assert.equal(checked(await b.client.from("follows").select("follower_id").eq("follower_id", b.id).eq("following_id", a.id), "Approved protected follow").length, 1);
  const signedMedia = checked(await b.client.storage.from("protected-post-media").createSignedUrl(privateMediaPath, 60), "Approved follower protected media");
  assert(signedMedia.signedUrl, "Approved follower did not receive a temporary protected-media URL");
  await browser.evaluate("document.querySelector('button[role=switch][aria-label=\"Protect my posts\"]').click()");
  await browser.waitFor("document.querySelector('button[role=switch][aria-label=\"Protect my posts\"]').getAttribute('aria-checked') === 'false'", "turn protection off");
  assert.equal(checked(await a.client.from("account_preferences").select("private_account").eq("user_id", a.id).single(), "Privacy preference persistence").private_account, false);
  await browser.evaluate("document.querySelector('button[role=switch][aria-label=\"Protect my posts\"]').click()");
  await browser.waitFor("document.querySelector('button[role=switch][aria-label=\"Protect my posts\"]').getAttribute('aria-checked') === 'true'", "turn protection back on");
  pass("settings UI approves follow requests and saves private-account changes");
  await checkComposeDialog(browser);
  const uiBody = `Temporary browser publishing verification ${randomUUID()}` +
    (process.env.RUN_RESPONSIVE_AUDIT ? "\n\nLong-link layout check: https://example.invalid/" + "long-unbroken-link-".repeat(12) : "");
  await browser.fill('[aria-label="Write your post"]', uiBody);
  await browser.evaluate("document.querySelector('[aria-label=\"Write your post\"]').closest('form').requestSubmit()");
  const publishedPostExpression = `Array.from(document.querySelectorAll('article')).some(article => article.innerText.includes(${JSON.stringify(uiBody)}))`;
  try {
    await browser.waitFor(publishedPostExpression, "published post");
  } catch (error) {
    const state = await browser.evaluate(`(() => ({
      route:location.pathname,
      dialog:document.querySelector('dialog[open]')?.innerText || null,
      composer:document.querySelector('[aria-label="Write your post"]')?.value || null,
      body:document.body.innerText.slice(-1200)
    }))()`);
    throw new Error(`${error.message}; publish state: ${JSON.stringify(state)}`);
  }
  await browser.waitFor("document.querySelector('dialog[open]')===null", "publishing closed post dialog");
  const uiPost = checked(await a.client.from("posts").select("id").eq("body", uiBody).eq("author_id", a.id).single(), "Browser post persistence");
  checked(await a.client.from("comments").insert(Array.from({ length: 26 }, (_, index) => ({
    post_id: uiPost.id, author_id: a.id, body: `Temporary paginated reply ${index + 1}`,
  }))), "Create temporary long conversation");
  await browser.waitFor(`document.querySelector('#post-${uiPost.id} a[aria-label="26 comments"]') !== null`, "comment count");
  assert(!await browser.evaluate("document.body.innerText.includes('Temporary paginated reply')"), "Replies leaked into the home feed");
  await browser.evaluate(`document.querySelector('#post-${uiPost.id} a[aria-label="26 comments"]').click()`);
  await browser.waitFor(`location.pathname === '/post/${uiPost.id}' && document.querySelectorAll('[data-reply-id]').length === 25`, "dedicated paginated conversation");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Load more replies').click()");
  await browser.waitFor("document.querySelectorAll('[data-reply-id]').length === 26", "remaining replies");
  const replyBody = "Temporary browser reply verification";
  await browser.fill('[aria-label="Write a comment"]', replyBody);
  await browser.evaluate("document.querySelector('[aria-label=\"Write a comment\"]').closest('form').requestSubmit()");
  await browser.waitFor(`Array.from(document.querySelectorAll('[data-reply-id]')).some(reply => reply.textContent.includes(${JSON.stringify(replyBody)}))`, "browser reply persistence");
  await checkCommentThreads(browser, {
    postId: uiPost.id, foreignPostId: post.id, client: a.client, otherClient: b.client,
    authorId: a.id, otherAuthorId: b.id,
  });
  await browser.navigate("/");
  await browser.waitFor(`document.getElementById('post-${uiPost.id}') !== null`, "return to feed");
  assert(!await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(replyBody)})`), "Reply expanded inline after returning home");
  pass("dedicated post pages, accurate reply counts and paginated long conversations");
  await browser.evaluate(`document.querySelector('#post-${uiPost.id} [aria-label="Bookmark"]').click()`);
  await browser.waitFor(`document.querySelector('#post-${uiPost.id} [aria-label="Remove bookmark"]') !== null`, "saved post");
  await browser.navigate("/bookmarks");
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(uiBody)})`, "bookmarks page");
  await browser.navigate("/settings");
  await browser.waitFor("document.querySelector('textarea') !== null", "profile settings");
  await browser.fill("textarea", "Temporary settings verification");
  await browser.evaluate("document.querySelector('textarea').closest('form').requestSubmit()");
  await browser.waitFor("document.body.innerText.includes('Your corner is updated.')", "profile update confirmation");
  const profile = checked(await a.client.from("profiles").select("bio").eq("id", a.id).single(), "Read updated profile");
  assert.equal(profile.bio, "Temporary settings verification");
  const oldHandle = firstProfile.username;
  reservedHandles.push(oldHandle);
  const nextHandle = `campus_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  await browser.evaluate("window.confirm=()=>true");
  await browser.fill('[aria-label="New public handle"]', nextHandle);
  await browser.evaluate("document.querySelector('[data-testid=\"form-handle-change\"]').requestSubmit()");
  await browser.waitFor("document.body.innerText.includes('Your new handle is live.')", "public handle change");
  const changedProfile = checked(await a.client.from("profiles").select("username").eq("id", a.id).single(), "Read changed handle");
  assert.equal(changedProfile.username, nextHandle);
  firstProfile.username = nextHandle;
  assert((await b.client.rpc("change_student_handle", { requested_handle: oldHandle })).error,
    "Another student reclaimed a previous handle");
  assert((await a.client.rpc("change_student_handle", { requested_handle: `fresh_${randomUUID().slice(0, 8)}` })).error,
    "A student changed their handle again during the 30-day cooldown");
  const handleAuditStage = process.env.RUN_HANDLE_SCREENSHOTS || process.env.RUN_RESPONSIVE_AUDIT;
  const handleAuditDir = handleAuditStage
    ? `generated-artifacts/responsive-audit/${handleAuditStage}`
    : null;
  if (handleAuditDir) await mkdir(handleAuditDir, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width, height: 844, deviceScaleFactor: 1, mobile: width <= 680,
    });
    await browser.navigate("/settings");
    await browser.waitFor("document.querySelector('[aria-label=\"New public handle\"]') !== null", "handle settings layout");
    const layout = await browser.evaluate(`(() => {
      const form=document.querySelector('[data-testid="form-handle-change"]');
      const input=document.querySelector('[aria-label="New public handle"]');
      const button=form?.querySelector('button[type=submit]');
      const inBounds=(element)=>{const r=element?.getBoundingClientRect();return Boolean(r&&r.width>0&&r.height>=40&&r.left>=0&&r.right<=innerWidth)};
      return {overflow:document.documentElement.scrollWidth>innerWidth,formVisible:Boolean(form&&form.checkVisibility()),inputVisible:inBounds(input),buttonVisible:inBounds(button)};
    })()`);
    assert(!layout.overflow && layout.formVisible && layout.inputVisible && layout.buttonVisible,
      `Handle settings do not fit at ${width}px: ${JSON.stringify(layout)}`);
    if (handleAuditDir) {
      await browser.evaluate("document.querySelector('[data-testid=\"form-handle-change\"]').scrollIntoView({block:'center'})");
      await new Promise((resolve) => setTimeout(resolve, 250));
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${handleAuditDir}/${width}-handle-settings.jpg`, Buffer.from(data, "base64"));
    }
  }
  await browser.send("Emulation.setDeviceMetricsOverride", {
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await browser.navigate(`/profile/${oldHandle}`);
  await browser.waitFor("document.body.innerText.includes('Can’t find that corner.')", "old handle URL no longer identifying the renamed profile");
  await browser.navigate(`/profile/${nextHandle}`);
  await browser.waitFor(`document.querySelector('.profile-full-handle')?.textContent === ${JSON.stringify(`@${nextHandle}`)}`, "new public profile URL");
  pass("handle change updates the profile, retires the old URL, reserves the old tag and enforces the cooldown");
  await browser.navigate("/settings");
  await browser.waitFor("document.querySelector('[aria-label=\"New public handle\"]')?.disabled", "handle cooldown shown in settings");
  await browser.fill('input[autocomplete="new-password"]', "visibility-check-only");
  await browser.evaluate("document.querySelector('[aria-label=\"Show password\"]').click()");
  assert(await browser.evaluate("document.querySelector('input[autocomplete=\"new-password\"]').type === 'text'"), "Settings password cannot be revealed");
  await browser.evaluate("document.querySelector('[aria-label=\"Hide password\"]').click()");
  assert(await browser.evaluate("document.querySelector('input[autocomplete=\"new-password\"]').value === 'visibility-check-only'"), "Settings password toggle cleared its value");
  await browser.fill('input[autocomplete="new-password"]', "");
  await browser.navigate("/settings/notifications");
  await browser.waitFor("document.querySelector('button[role=switch][aria-label=\"Likes\"]') !== null", "notification preferences");
  await browser.evaluate("document.querySelector('button[role=switch][aria-label=\"Likes\"]').click()");
  await browser.waitFor("document.querySelector('button[role=switch][aria-label=\"Likes\"]').getAttribute('aria-checked') === 'false'", "disable like notifications");
  const notificationsBeforeDisabledLike = checked(await a.client.from("notifications").select("id").eq("recipient_id", a.id).eq("kind", "like"), "Read like notifications").length;
  checked(await b.client.from("likes").delete().eq("post_id", post.id).eq("user_id", b.id), "Remove initial like");
  checked(await b.client.from("likes").insert({ post_id: post.id, user_id: b.id }), "Like with notifications disabled");
  assert.equal(checked(await a.client.from("notifications").select("id").eq("recipient_id", a.id).eq("kind", "like"), "Verify disabled like notifications").length, notificationsBeforeDisabledLike);
  pass("notification settings are saved and enforced by the database trigger");

  const otherProfile = profiles.find((profile) => profile.id === b.id);
  const safetyPost = checked(await b.client.from("posts").insert({
    author_id: b.id, body: `Temporary mute verification ${randomUUID()}`,
  }).select("id").single(), "Create temporary mute post");
  const mutedReply = checked(await b.client.from("comments").insert({
    post_id: uiPost.id, author_id: b.id, body: "Temporary reply hidden by mute.",
  }).select("id").single(), "Create temporary mute reply");
  await browser.navigate(`/profile/${otherProfile.username}`);
  await browser.waitFor("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]') !== null", "profile safety actions");
  await browser.evaluate("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]').click()");
  await browser.waitFor("document.querySelector('[data-testid=\"button-toggle-mute-profile\"]')?.textContent.includes('Unmute')", "mute action saved");
  assert.equal(checked(await a.client.from("posts").select("id").eq("id", safetyPost.id), "Muted feed visibility").length, 0);
  assert.equal(checked(await a.client.from("comments").select("id").eq("id", mutedReply.id), "Muted reply visibility").length, 0);
  assert.equal(checked(await b.client.from("comments").select("id").eq("id", mutedReply.id), "Mute does not hide a student's own reply").length, 1);
  assert.equal(checked(await guest.from("posts").select("id").eq("id", safetyPost.id), "Mute does not hide posts for other students").length, 1);
  assert.equal(checked(await a.client.from("notifications").select("id").eq("recipient_id", a.id).eq("actor_id", b.id).eq("post_id", uiPost.id), "Muted notification visibility").length, 0);
  assert.equal(checked(await a.client.rpc("my_safety_list", { relationship_kind: "muted" }), "Read private mute list")[0]?.profile_id, b.id);
  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "manage muted accounts");
  pass("profile mute control, feed/reply/notification filtering, and private mute list");

  if (process.env.RUN_RESPONSIVE_AUDIT) {
    const directory = `generated-artifacts/responsive-audit/${process.env.RUN_RESPONSIVE_AUDIT}`;
    await mkdir(directory, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
      await browser.navigate("/settings/privacy");
      await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "populated privacy safety lists");
      const layout = await browser.evaluate(`(() => {
        const row=document.querySelector('[data-testid="row-muted-account-${b.id}"]');
        const action=row?.querySelector('button');
        const bounds=action?.getBoundingClientRect();
        return {
          overflow:document.documentElement.scrollWidth>innerWidth,
          rowVisible:Boolean(row && row.checkVisibility()),
          actionVisible:Boolean(bounds && bounds.width>=36 && bounds.height>=40 && bounds.left>=0 && bounds.right<=innerWidth)
        };
      })()`);
      assert(!layout.overflow && layout.rowVisible && layout.actionVisible, `Muted-account list does not fit at ${width}px`);
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${directory}/${width}-populated-safety-settings.jpg`, Buffer.from(data, "base64"));
    }
  }

  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') !== null`, "muted-account settings row");
  await browser.evaluate(`document.querySelector('[data-testid="button-unmute-${b.id}"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="row-muted-account-${b.id}"]') === null`, "unmuted account removed from private list");
  assert.equal(checked(await a.client.from("user_mutes").select("muted_id").eq("muted_id", b.id), "Unmute persistence").length, 0);

  if (process.env.RUN_RESPONSIVE_AUDIT) {
    checked(await a.client.from("profiles").update({
      display_name: "TemporaryStudentName01234567890123456789",
      bio: "Temporary responsive-layout fixture. " + "UnbrokenBiographyText".repeat(6),
      school: "TemporaryCampusNameWithoutSpaces".repeat(3),
    }).eq("id", a.id), "Prepare long temporary profile fields");
    const otherAuditPost = checked(await b.client.from("posts").insert({
      author_id: b.id, body: "Temporary layout-check post from another account.",
    }).select("id").single(), "Prepare temporary reportable post");
    await captureResponsiveAudit(browser, {
      postId: uiPost.id,
      otherPostId: otherAuditPost.id,
      username: profiles.find(profile => profile.id === a.id).username,
      stage: process.env.RUN_RESPONSIVE_AUDIT,
      statesOnly: Boolean(process.env.RUN_RESPONSIVE_STATES_ONLY),
    });
  }
  await checkReferenceLayout(browser, {postId:uiPost.id,username:profiles.find(profile => profile.id === a.id).username});
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width <= 680 });
    for (const route of ["/", `/post/${uiPost.id}`, "/settings", "/settings/privacy", "/settings/notifications", "/settings/accessibility"]) {
      await browser.navigate(route);
      const fits = await browser.evaluate("document.documentElement.scrollWidth <= innerWidth");
      assert(fits, `Signed-in layout overflow at ${width}px`);
    }
  }

  checked(await b.client.from("follows").delete().eq("follower_id", b.id).eq("following_id", a.id), "Prepare pending request for block test");
  const pendingRequest = checked(await b.client.from("follow_requests")
    .insert({ requester_id: b.id, target_id: a.id }).select("id").single(), "Create pending request for block test");
  await browser.navigate(`/profile/${otherProfile.username}`);
  await browser.waitFor("document.querySelector('[data-testid=\"button-block-profile\"]') !== null", "profile block control");
  await browser.evaluate("window.confirm = () => true; document.querySelector('[data-testid=\"button-block-profile\"]').click()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "blocked profile returns to feed");
  assert.equal(checked(await a.client.rpc("is_blocked_between", { target_profile_id: b.id }), "Block visibility for blocker"), true);
  assert.equal(checked(await b.client.rpc("is_blocked_between", { target_profile_id: a.id }), "Block visibility for blocked student"), true);
  assert.equal(checked(await a.client.from("follows").select("follower_id").eq("following_id", b.id).eq("follower_id", b.id), "Block removes follow").length, 0);
  assert.equal(checked(await b.client.from("follow_requests").select("id").eq("id", pendingRequest.id), "Block removes pending request").length, 0);
  assert.equal(checked(await a.client.from("posts").select("id").eq("author_id", b.id), "Block hides target feed").length, 0);
  await browser.navigate("/settings/privacy");
  await browser.waitFor(`document.querySelector('[data-testid="row-blocked-account-${b.id}"]') !== null`, "manage blocked accounts");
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
  pass("mutual block enforcement, follow/request cleanup, and unblock controls");

  await browser.navigate("/");
  await browser.waitFor(`document.getElementById('post-${uiPost.id}') !== null`, "feed render");
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await mkdir("generated-artifacts", { recursive: true });
  const screenshot = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
  await writeFile("generated-artifacts/runsecrets-signed-in-check.jpg", Buffer.from(screenshot.data, "base64"));
  assert.equal(browser.exceptions.length, 0, "Signed-in browser had an uncaught exception");
  assert.equal(browser.serverErrors.length, 0, "A signed-in request returned a server error");
  pass("actual browser login, publishing, bookmarking and profile settings");
} finally {
  for (const timer of timers) clearTimeout(timer);
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(students.map((student) => student.client.removeAllChannels()));
  if (uploads.length) {
    const result = await admin.storage.from("post-media").remove(uploads);
    if (result.error) cleanupFailed = true;
  }
  if (protectedUploads.length) {
    const result = await admin.storage.from("protected-post-media").remove(protectedUploads);
    if (result.error) cleanupFailed = true;
  }
  if (reservedHandles.length) {
    const result = await admin.from("reserved_student_handles").delete().in("username", reservedHandles);
    if (result.error) cleanupFailed = true;
  }
  for (const student of students) {
    const result = await admin.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (students.length) {
    const remaining = await admin.from("profiles").select("id").in("id", students.map((student) => student.id));
    if (remaining.error || remaining.data?.length) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Live-test cleanup needs attention; temporary data may remain");
  console.log("Removed temporary accounts, their posts and interactions, and test uploads.");
}

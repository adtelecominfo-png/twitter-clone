import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser, sleep } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live story tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live story-test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "An operator key is unavailable; live story tests cannot run.");
const keys = await keyResponse.json();
const serviceKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(serviceKey, "No operator key is available for story-test cleanup.");
const service = createClient(url, serviceKey, options);
const students = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || "service error"}).`);
  return result.data;
}

async function setStoryVisibility(student, value) {
  const existing = checked(await student.client.from("account_preferences")
    .select("user_id").eq("user_id", student.id).maybeSingle(), "Read story privacy");
  if (existing) {
    checked(await student.client.from("account_preferences").update({ story_visibility: value })
      .eq("user_id", student.id), "Update story privacy");
  } else {
    checked(await student.client.from("account_preferences").insert({ user_id: student.id, story_visibility: value }),
      "Create story privacy");
  }
}

async function login(student) {
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in home feed");
}

async function signOut() {
  await browser.navigate("/settings");
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button => button.textContent.includes('Sign out'))", "sign-out button");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button => button.textContent.includes('Sign out')).click()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('a[href=\"/login\"]') !== null", "signed-out state");
}

try {
  for (let index = 0; index < 3; index++) {
    const email = `runsecrets-stories-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary story verification" },
    }), "Create temporary story account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary story account");
    students.push({ id: user.id, email, password, client });
  }
  const [owner, follower, outsider] = students;
  await setStoryVisibility(owner, "everyone");
  checked(await follower.client.from("follows").insert({ follower_id: follower.id, following_id: owner.id }), "Follow story owner");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(owner);
  await browser.navigate("/settings/privacy");
  await browser.waitFor("document.querySelector('[aria-label=\"Who can view my stories\"]') !== null", "story privacy preference");
  await browser.evaluate("(() => { const select=document.querySelector('[aria-label=\"Who can view my stories\"]'); select.value='followers'; select.dispatchEvent(new Event('change',{bubbles:true})); })()");
  await browser.waitFor("document.querySelector('[aria-label=\"Who can view my stories\"]').value === 'followers' && document.body.innerText.includes('Saved to your account.')", "saved story privacy preference");
  await browser.navigate("/");
  const imagePath = `${owner.id}/${randomUUID()}.png`;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S6kAAAAASUVORK5CYII=", "base64");
  checked(await owner.client.storage.from("story-media").upload(imagePath, new Blob([png], { type: "image/png" }), { contentType: "image/png" }),
    "Upload private story image");
  checked(await owner.client.rpc("create_story", {
    story_kind: "image", story_body: null, story_caption: "A private image story", story_media_path: imagePath,
    story_content_warning: null, story_audience: null,
  }), "Create private image story");
  const outsiderStories = checked(await outsider.client.rpc("list_story_feed"), "Read outsider story feed");
  assert(!outsiderStories.some((story) => story.user_id === owner.id), "A non-follower saw a followers-only story.");
  await browser.waitFor("document.querySelector('[aria-label=\"Create a story\"]') !== null", "story tray");
  await browser.evaluate("document.querySelector('[aria-label=\"Create a story\"]').click()");
  await browser.waitFor("document.querySelector('[data-testid=\"story-body\"]') !== null", "text story composer");
  const storyText = `A short-lived campus thought ${randomUUID()}`;
  await browser.fill('[data-testid="story-body"]', storyText);
  const draftState = await browser.evaluate("({ value: document.querySelector('[data-testid=\"story-body\"]').value, disabled: document.querySelector('.story-primary-button').disabled })");
  assert(draftState.value === storyText && !draftState.disabled, "Story composer did not capture the text draft.");
  await browser.evaluate("document.querySelector('.story-compose-form').requestSubmit()");
  await browser.waitFor("document.querySelector('[aria-label=\"Your story, 2 parts\"]') !== null || document.querySelector('[role=\"alert\"].story-error') !== null", "published text story");
  const publishState = await browser.evaluate(`(() => ({ published: Boolean(document.querySelector('[aria-label="Your story, 2 parts"]')), errors: [...document.querySelectorAll('.story-error')].map(node=>node.textContent) }))()`);
  assert(publishState.published, `Text story did not publish: ${publishState.errors.join("; ") || "no error displayed"}.`);
  const story = checked(await owner.client.from("stories").select("id,story_kind,body,audience,expires_at")
    .eq("user_id", owner.id).eq("body", storyText).single(), "Verify published text story");
  assert.equal(story.audience, "followers", "The story did not use the account's default audience.");
  assert.equal(story.story_kind, "text");
  assert(new Date(story.expires_at).getTime() > Date.now() && new Date(story.expires_at).getTime() < Date.now() + 24.1 * 60 * 60 * 1000,
    "The story expiry is not about 24 hours after publication.");

  await browser.evaluate("document.querySelector('[aria-label=\"Your story, 2 parts\"]').click()");
  await browser.waitFor(`document.querySelector('.story-viewer')?.innerText.includes(${JSON.stringify(storyText)})`, "owner story viewer");
  await browser.evaluate("document.querySelector('[aria-label=\"Close story\"]').click()");
  await browser.waitFor("document.querySelector('.story-viewer') === null", "closed story viewer");
  await browser.evaluate("document.querySelector('[aria-label=\"Create a story\"]').click()");
  await browser.waitFor("document.querySelector('[data-testid=\"story-body\"]') !== null", "story composer responsive state");

  const screenshots = "generated-artifacts/responsive-audit/stories";
  await mkdir(screenshots, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(100);
    const composer = await browser.evaluate(`(() => {
      const dialog=document.querySelector('.story-compose-dialog')?.getBoundingClientRect();
      return {fits:document.documentElement.scrollWidth<=innerWidth && Boolean(dialog && dialog.left>=0 && dialog.right<=innerWidth), width:innerWidth, scrollWidth:document.documentElement.scrollWidth};
    })()`);
    assert(composer.fits, `Story composer overflows at ${width}px: ${JSON.stringify(composer)}.`);
    if (width === 320 || width === 1280) {
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${screenshots}/${width}-composer.jpg`, Buffer.from(data, "base64"));
    }
  }
  await browser.evaluate("document.querySelector('[aria-label=\"Close story composer\"]').click()");
  await signOut();
  await login(follower);
  await browser.waitFor("document.querySelector('button.story-avatar-button:not(.add-story-button)') !== null", "follower story tray");
  await browser.evaluate("document.querySelector('button.story-avatar-button:not(.add-story-button)').click()");
  await browser.waitFor(`document.querySelector('.story-viewer')?.innerText.includes(${JSON.stringify(storyText)})`, "follower opens text story");

  const visibility = checked(await follower.client.rpc("list_story_feed"), "Read follower story feed");
  const visibleStory = visibility.find((item) => item.story_id === story.id);
  assert(visibleStory, "An approved follower could not see the story.");
  const imageStory = visibility.find((item) => item.story_kind === "image" && item.user_id === owner.id);
  assert(imageStory, "The follower could not read the image story metadata.");
  const signed = await follower.client.storage.from("story-media").createSignedUrl(imageStory.media_path, 60);
  assert(!signed.error && signed.data?.signedUrl, "The follower could not open authorized story media.");

  await browser.evaluate("document.querySelector('[aria-label=\"Next story\"]').click()");
  await browser.waitFor("document.querySelector('.story-viewer-media')?.tagName === 'IMG' && document.querySelector('.story-viewer-media').complete && document.querySelector('.story-viewer-media').naturalWidth > 0", "private story image viewer");
  await browser.evaluate("document.querySelector('[aria-label=\"Previous story\"]').click()");
  await browser.waitFor(`document.querySelector('.story-viewer')?.innerText.includes(${JSON.stringify(storyText)})`, "return to text story");
  await browser.evaluate("document.querySelector('[aria-label=\"React ✨\"]').click()");
  const reply = `A private story reply ${randomUUID()}`;
  await browser.fill("#story-reply", reply);
  await browser.evaluate("document.querySelector('.story-reply-form').requestSubmit()");
  await browser.waitFor("document.querySelector('.story-feedback')?.textContent.includes('Reply sent privately')", "private story reply");
  const replyRow = checked(await service.from("story_replies").select("id,story_id,sender_id,body")
    .eq("story_id", story.id).eq("sender_id", follower.id).single(), "Verify private story reply");
  assert.equal(replyRow.body, reply);
  await browser.evaluate("document.querySelector('[aria-label=\"Report story\"]').click()");
  await browser.waitFor("document.querySelector('#story-report-reason') !== null", "story report form");
  await browser.fill("#story-report-reason", "This temporary story needs a safety review.");
  await browser.evaluate("document.querySelector('.story-report-form').requestSubmit()");
  await browser.waitFor("document.querySelector('.story-feedback')?.textContent.includes('sent for review')", "story report confirmation");
  const report = checked(await service.from("reports").select("id,story_id,reporter_id,reason")
    .eq("story_id", story.id).eq("reporter_id", follower.id).single(), "Verify story report");
  assert(report.id);
  assert.equal(report.reason, "This temporary story needs a safety review.");
  const reactions = checked(await service.from("story_reactions").select("reaction")
    .eq("story_id", story.id).eq("user_id", follower.id).single(), "Verify private story reaction");
  assert.equal(reactions.reaction, "✨");
  const ownerNotifications = checked(await service.from("notifications").select("kind")
    .eq("recipient_id", owner.id).eq("story_id", story.id), "Verify story activity notifications");
  assert(ownerNotifications.some((item) => item.kind === "story_reaction"));
  assert(ownerNotifications.some((item) => item.kind === "story_reply"));
  assert(!JSON.stringify(visibility).includes(owner.email), "The story feed exposed an account email.");

  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(120);
    const layout = await browser.evaluate(`(() => {
      const dialog=document.querySelector('.story-viewer')?.getBoundingClientRect();
      const controls=[...document.querySelectorAll('.story-viewer-footer button')].map(button=>button.getBoundingClientRect());
      return {fits:document.documentElement.scrollWidth<=innerWidth && Boolean(dialog && dialog.left>=0 && dialog.right<=innerWidth && controls.every(rect=>rect.left>=0 && rect.right<=innerWidth)),width:innerWidth,scrollWidth:document.documentElement.scrollWidth};
    })()`);
    assert(layout.fits, `Story viewer overflows at ${width}px: ${JSON.stringify(layout)}.`);
    if (width === 320 || width === 1280) {
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${screenshots}/${width}-viewer.jpg`, Buffer.from(data, "base64"));
    }
  }

  const viewRows = await service.from("story_views").select("viewer_id").eq("story_id", story.id);
  assert(!viewRows.error && viewRows.data?.some((row) => row.viewer_id === follower.id), "Story views were not recorded.");
  const ownerStats = checked(await owner.client.rpc("list_story_feed"), "Read owner-only story analytics");
  assert.equal(Number(ownerStats.find((item) => item.story_id === story.id)?.view_count), 1);
  const privateViews = await follower.client.from("story_views").select("viewer_id").eq("story_id", story.id);
  assert.equal(privateViews.error?.code, "42501", "The viewer could access other viewers' identities.");

  const videoPath = `${owner.id}/${randomUUID()}.webm`;
  const video = execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=purple:s=64x64:r=10:d=1",
    "-an", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-f", "webm", "pipe:1",
  ], { maxBuffer: 2 * 1024 * 1024 });
  checked(await owner.client.storage.from("story-media").upload(videoPath, new Blob([video], { type: "video/webm" }), { contentType: "video/webm" }),
    "Upload private story video");
  const videoStoryId = checked(await owner.client.rpc("create_story", {
    story_kind: "video", story_body: null, story_caption: "A short campus video", story_media_path: videoPath,
    story_content_warning: null, story_audience: null,
  }), "Create private video story");

  await signOut();
  await login(owner);
  await browser.waitFor("document.querySelector('[aria-label=\"Your story, 3 parts\"]') !== null", "owner story with video");
  await browser.evaluate("document.querySelector('[aria-label=\"Your story, 3 parts\"]').click()");
  await browser.waitFor("document.querySelector('.story-viewer-media')?.tagName === 'VIDEO' && document.querySelector('.story-viewer-media').readyState >= 2 && document.querySelector('.story-viewer-media').videoWidth > 0", "video story playback");
  await browser.evaluate("(() => { const video=document.querySelector('.story-viewer-media'); video.muted=true; return video.play(); })()");
  await browser.waitFor("document.querySelector('.story-viewer-media')?.ended === true", "video story playback completion");
  await browser.evaluate("window.confirm=()=>true; document.querySelector('[aria-label=\"Delete story\"]').click()");
  await browser.waitFor("document.querySelector('[aria-label=\"Your story, 2 parts\"]') !== null", "deleted video story");
  assert(!checked(await service.from("stories").select("id").eq("id", videoStoryId).maybeSingle(), "Check deleted video story"),
    "A deleted story remained in the database.");
  await browser.evaluate("document.querySelector('[aria-label=\"Your story, 2 parts\"]').click()");
  await browser.waitFor(`document.querySelector('.story-viewer')?.innerText.includes(${JSON.stringify(storyText)})`, "remaining text story");
  await browser.evaluate("document.querySelector('[aria-label=\"Next story\"]').click()");
  await browser.waitFor("document.querySelector('.story-viewer-media')?.tagName === 'IMG'", "remaining image story");
  await browser.evaluate("window.confirm=()=>true; document.querySelector('[aria-label=\"Delete story\"]').click()");
  await browser.waitFor("document.querySelector('[aria-label=\"Your story, 1 part\"]') !== null", "deleted image story");
  assert(!checked(await service.from("stories").select("id").eq("media_path", imagePath).maybeSingle(), "Check deleted image story"),
    "Deleting a story did not remove its record.");

  await service.from("stories").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", story.id);
  const expiredFeed = checked(await follower.client.rpc("list_story_feed"), "Verify expired story feed");
  assert(!expiredFeed.some((item) => item.story_id === story.id), "An expired story remained visible.");
  await owner.client.rpc("cleanup_my_expired_stories");

  assert.equal(browser.exceptions.length, 0, "Stories produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Stories returned a server error.");
  console.log("PASS text/image story creation, follower privacy, 24-hour expiry, reactions, private replies, reporting, and responsive layouts.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  for (const student of students) {
    const objects = await service.storage.from("story-media").list(student.id);
    if (objects.error) cleanupFailed = true;
    else {
      const paths = objects.data.map((entry) => `${student.id}/${entry.name}`);
      if (paths.length) {
        const removed = await service.storage.from("story-media").remove(paths);
        if (removed.error) cleanupFailed = true;
      }
    }
    await student.client.auth.signOut().catch(() => {});
    const result = await service.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (students.length) {
    const remaining = await service.from("profiles").select("id").in("id", students.map((student) => student.id));
    if (remaining.error || remaining.data?.length) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Story-test cleanup needs attention; temporary data or media may remain.");
  console.log("Removed temporary students and story-test media.");
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { openPreviewBrowser, sleep } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live video-post tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live video-post test configuration is incomplete.");

const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "An operator key is unavailable; live video-post tests cannot run.");
const keys = await keyResponse.json();
const serviceKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(serviceKey, "No operator key is available for video-post test cleanup.");
const authOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(url, serviceKey, authOptions);
const students = [];
let browser;
let tempDirectory;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || result.error.status || "service error"}).`);
  return result.data;
}

async function login(student) {
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null && document.querySelector('dialog.compose-dialog') !== null", "signed-in home feed and composer");
}

try {
  const email = `runsecrets-video-${randomUUID()}@example.invalid`;
  const password = `Aa1!${randomBytes(24).toString("base64url")}`;
  const { user } = checked(await service.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { school: "Temporary video-post test" },
  }), "Create temporary video-post account");
  const client = createClient(url, publicKey, authOptions);
  const student = { id: user.id, email, password, client };
  students.push(student);
  checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary video-post account");

  tempDirectory = await mkdtemp(path.join(os.tmpdir(), "runsecrets-video-post-"));
  const videoFile = path.join(tempDirectory, "campus-clip.webm");
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=12",
    "-t", "2", "-an", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "180k",
    "-f", "webm", videoFile,
  ], { stdio: "pipe", timeout: 30_000 });

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(student);
  await browser.evaluate("document.querySelector('button[aria-label=\"Create post\"]').click()");
  await browser.waitFor("document.querySelector('dialog[open]') !== null && document.querySelector('[aria-label=\"Attach a photo or video\"]') !== null", "post composer");
  await browser.setFileInputFiles('input[aria-label="Attach a photo or video"]', videoFile);
  await browser.waitFor("document.querySelector('video[aria-label=\"Video preview before publishing\"][controls]') !== null", "video preview");
  const caption = `Temporary video upload ${randomUUID()}`;
  await browser.fill('textarea[aria-label="Write your post"]', caption);
  await browser.send("Network.emulateNetworkConditions", {
    offline: false, latency: 50, downloadThroughput: 1_000_000, uploadThroughput: 80_000,
  });
  await browser.evaluate("document.querySelector('button[aria-label=\"Publish post\"]').click()");
  await browser.waitFor("document.querySelector('[role=\"progressbar\"][aria-label=\"Media upload progress\"]') !== null", "media upload progress indicator");
  await browser.waitFor(`Array.from(document.querySelectorAll('article.post-row')).some(post => post.innerText.includes(${JSON.stringify(caption)}) && post.querySelector('video[controls]'))`, "published video post");
  await browser.send("Network.emulateNetworkConditions", {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
  });

  const post = checked(await service.from("posts").select("id,body,media_url,media_path")
    .eq("author_id", student.id).eq("body", caption).single(), "Verify persisted video post");
  assert.equal(post.media_path, null, "An open account should use its public-media URL.");
  assert(post.media_url?.endsWith(".webm"), "The uploaded video URL did not preserve its playable extension.");
  const mediaPath = decodeURIComponent(new URL(post.media_url).pathname.split("/post-media/")[1]);
  const downloaded = checked(await service.storage.from("post-media").download(mediaPath), "Read uploaded video");
  assert(downloaded.size > 100, "The uploaded video object was unexpectedly empty.");

  await browser.navigate("/explore");
  await browser.evaluate(`Array.from(document.querySelectorAll('[role="tab"]'))
    .find(tab => tab.textContent.trim() === "Videos")?.click()`);
  await browser.waitFor(`Array.from(document.querySelectorAll('article.post-row')).some(post =>
    post.innerText.includes(${JSON.stringify(caption)}) && post.querySelector('video[controls]'))`, "video discovery filter");

  const studentProfile = checked(await service.from("profiles").select("username")
    .eq("id", student.id).single(), "Read temporary student profile");
  await browser.navigate(`/profile/${studentProfile.username}`);
  await browser.waitFor("document.querySelector('.profile-intro') !== null", "student profile");

  await browser.navigate(`/post/${post.id}`);
  await browser.waitFor("document.querySelector('article.post-row video')?.readyState >= 2 && document.querySelector('article.post-row video').videoWidth > 0", "video media loads in the post page");
  await browser.evaluate("(() => { const video=document.querySelector('article.post-row video'); video.muted=true; return video.play(); })()");
  await browser.waitFor("document.querySelector('article.post-row video')?.ended === true", "video playback completes");

  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(120);
    const layout = await browser.evaluate(`(() => {
      const video=document.querySelector('article.post-row video');
      const rect=video?.getBoundingClientRect();
      return {
        fits:document.documentElement.scrollWidth<=innerWidth
          && Boolean(rect && rect.left>=0 && rect.right<=innerWidth && rect.width<=innerWidth),
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,videoWidth:rect?.width,
      };
    })()`);
    assert(layout.fits, `Video post does not fit at ${width}px: ${JSON.stringify(layout)}.`);
  }

  assert.equal(browser.exceptions.length, 0, "Video post flow produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Video post flow returned a server error.");
  console.log("PASS MP4/WebM post upload, progress display, persisted public media, playback, and 320–1280px layout.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  for (const student of students) {
    const deletedPosts = await service.from("posts").delete().eq("author_id", student.id);
    if (deletedPosts.error) cleanupFailed = true;
    const files = await service.storage.from("post-media").list(student.id);
    if (files.error) cleanupFailed = true;
    else if (files.data.length) {
      const removed = await service.storage.from("post-media")
        .remove(files.data.map((file) => `${student.id}/${file.name}`));
      if (removed.error) cleanupFailed = true;
    }
    await student.client.auth.signOut().catch(() => {});
    const result = await service.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
  if (cleanupFailed) throw new Error("Video-post test cleanup needs attention; temporary data or media may remain.");
}

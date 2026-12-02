import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live video-post tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live post-media test configuration is incomplete.");

const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "Temporary post-media test setup is not authorized.");
const keys = await keyResponse.json();
const serviceKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(serviceKey, "Temporary post-media cleanup is not authorized.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(url, serviceKey, options);
const email = `${randomUUID()}@runsecrets.test`;
const password = randomBytes(24).toString("base64url");
let userId = null;
let communityId = null;
const uploads = [];

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || result.error.statusCode || "service error"}).`);
  return result.data;
}

try {
  const created = checked(await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { school: "Temporary post-media test" },
  }), "Temporary student setup");
  userId = created.user.id;
  const student = createClient(url, publicKey, options);
  checked(await student.auth.signInWithPassword({ email, password }), "Temporary student sign-in");

  const publicPath = `${userId}/${randomUUID()}.mp4`;
  checked(await student.storage.from("post-media").upload(
    publicPath, Buffer.from("00000018ftypisom"), { contentType: "video/mp4", upsert: false },
  ), "Public video upload");
  uploads.push({ bucket: "post-media", path: publicPath });
  const publicUrl = student.storage.from("post-media").getPublicUrl(publicPath).data.publicUrl;
  const publicPost = checked(await student.from("posts").insert({
    author_id: userId,
    body: "Temporary public video validation.",
    media_url: publicUrl,
    media_type: "video",
  }).select("id,media_type").single(), "Public video post creation");
  assert.equal(publicPost.media_type, "video");

  const communitySlug = `video-test-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  communityId = checked(await student.rpc("create_community_with_visibility", {
    community_name: "Temporary video test",
    community_slug: communitySlug,
    community_description: "Temporary media policy validation.",
    community_rules: "Temporary test only.",
    community_visibility: "private",
  }), "Private community setup");
  const privatePath = `${communityId}/${userId}/${randomUUID()}.mp4`;
  checked(await student.storage.from("private-community-media").upload(
    privatePath, Buffer.from("00000018ftypisom"), { contentType: "video/mp4", upsert: false },
  ), "Private community video upload");
  uploads.push({ bucket: "private-community-media", path: privatePath });
  const privatePost = checked(await student.from("posts").insert({
    author_id: userId,
    body: "Temporary private community video validation.",
    community_id: communityId,
    media_path: privatePath,
    media_type: "video",
  }).select("id,media_type,media_path").single(), "Private community video post creation");
  assert.equal(privatePost.media_type, "video");
  assert.equal(privatePost.media_path, privatePath);
  checked(await student.storage.from("private-community-media").createSignedUrl(privatePath, 60), "Private video signed URL");
  console.log("Live public and private-community video uploads and post metadata passed.");
} finally {
  const cleanupErrors = [];
  for (const item of uploads) {
    const removed = await service.storage.from(item.bucket).remove([item.path]);
    if (removed.error) cleanupErrors.push(`media (${removed.error.statusCode || "storage error"})`);
  }
  if (communityId) {
    const removed = await service.from("communities").delete().eq("id", communityId);
    if (removed.error) cleanupErrors.push(`community (${removed.error.code || "database error"})`);
  }
  if (userId) {
    const deleted = await service.auth.admin.deleteUser(userId);
    if (deleted.error) cleanupErrors.push(`student (${deleted.error.code || "auth error"})`);
  }
  if (cleanupErrors.length) throw new Error(`Temporary post-media cleanup failed: ${cleanupErrors.join(", ")}.`);
}

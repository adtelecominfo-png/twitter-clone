import test from "node:test";
import assert from "node:assert/strict";
import { inspectPostMediaFile, isVideoPostMedia, postMediaAccept } from "../artifacts/runsecrets/src/lib/post-media.js";

const mediaFile = (type, size) => ({ type, size });

test("accepts supported image and video formats within their separate limits", () => {
  assert.equal(inspectPostMediaFile(mediaFile("image/webp", 5 * 1024 * 1024)).valid, true);
  assert.deepEqual(inspectPostMediaFile(mediaFile("video/mp4", 50 * 1024 * 1024)), {
    valid: true,
    kind: "video",
    extension: "mp4",
  });
  assert(postMediaAccept.includes("video/mp4"));
  assert(postMediaAccept.includes("video/webm"));
});

test("rejects unsupported types and files over the media-specific size limit", () => {
  assert.equal(inspectPostMediaFile(mediaFile("video/quicktime", 1000)).valid, false);
  assert.match(inspectPostMediaFile(mediaFile("image/png", 5 * 1024 * 1024 + 1)).message, /5 MB/);
  assert.match(inspectPostMediaFile(mediaFile("video/webm", 50 * 1024 * 1024 + 1)).message, /50 MB/);
});

test("detects videos from public or protected storage paths with signed URL queries", () => {
  assert.equal(isVideoPostMedia({ media_url: "https://cdn.example/video.mp4" }), true);
  assert.equal(isVideoPostMedia({ media_path: "student-id/clip.webm" }), true);
  assert.equal(isVideoPostMedia({ media_url: "https://cdn.example/photo.webp?token=one" }), false);
  assert.equal(isVideoPostMedia({}), false);
});

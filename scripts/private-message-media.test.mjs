import assert from "node:assert/strict";
import test from "node:test";
import {
  inspectPrivateMessageMedia,
  privateMessageMediaLabel,
  PRIVATE_MESSAGE_MEDIA_LIMITS,
} from "../artifacts/runsecrets/src/lib/private-message-media.js";

const file = (name, type, size = 10) => ({ name, type, size });

test("private message media accepts the supported photo, video, and voice formats", () => {
  assert.deepEqual(inspectPrivateMessageMedia(file("campus.png", "image/png")), {
    kind: "photo", mime: "image/png", extension: "png",
  });
  assert.deepEqual(inspectPrivateMessageMedia(file("clip.webm", "video/webm")), {
    kind: "video", mime: "video/webm", extension: "webm",
  });
  assert.deepEqual(inspectPrivateMessageMedia(file("voice.webm", "audio/webm;codecs=opus")), {
    kind: "voice", mime: "audio/webm", extension: "webm",
  });
  assert.deepEqual(inspectPrivateMessageMedia(file("voice.m4a", "audio/mp4"), "voice"), {
    kind: "voice", mime: "audio/mp4", extension: "m4a",
  });
});

test("private message media enforces per-kind limits and rejects unsupported files", () => {
  for (const [kind, limit] of Object.entries(PRIVATE_MESSAGE_MEDIA_LIMITS)) {
    const type = kind === "photo" ? "image/jpeg" : kind === "video" ? "video/mp4" : "audio/webm";
    assert.equal(inspectPrivateMessageMedia(file("valid.bin", type, limit), kind).kind, kind);
    assert.throws(() => inspectPrivateMessageMedia(file("large.bin", type, limit + 1), kind), /too large/);
  }
  assert.throws(() => inspectPrivateMessageMedia(file("secret.exe", "application/octet-stream")), /Use a JPG/);
  assert.throws(() => inspectPrivateMessageMedia(file("empty.png", "image/png", 0)), /non-empty/);
});

test("private media has short, clear labels in message previews", () => {
  assert.equal(privateMessageMediaLabel("photo"), "Photo");
  assert.equal(privateMessageMediaLabel("video"), "Video");
  assert.equal(privateMessageMediaLabel("voice"), "Voice note");
  assert.equal(privateMessageMediaLabel(null), "Attachment");
});

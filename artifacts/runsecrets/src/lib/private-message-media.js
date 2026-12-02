export const PRIVATE_MESSAGE_MEDIA_BUCKET = "private-message-media";
export const PRIVATE_MESSAGE_MEDIA_LIMITS = Object.freeze({
  photo: 5 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  voice: 10 * 1024 * 1024,
});

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
const VOICE_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg"]);

export function inspectPrivateMessageMedia(file, preferredKind = null) {
  if (!file || typeof file.name !== "string" || !Number.isFinite(file.size) || file.size <= 0) {
    throw new Error("Choose a non-empty media file.");
  }

  const mime = String(file.type || "").split(";")[0].trim().toLowerCase();
  const kind = preferredKind || (
    PHOTO_TYPES.has(mime) ? "photo" :
      VIDEO_TYPES.has(mime) ? "video" :
        VOICE_TYPES.has(mime) ? "voice" : null
  );
  const acceptedTypes = kind === "photo" ? PHOTO_TYPES : kind === "video" ? VIDEO_TYPES : kind === "voice" ? VOICE_TYPES : null;
  if (!acceptedTypes || !acceptedTypes.has(mime)) {
    throw new Error("Use a JPG, PNG, WebP, GIF, MP4, WebM, or supported voice recording.");
  }
  if (file.size > PRIVATE_MESSAGE_MEDIA_LIMITS[kind]) {
    const limit = kind === "video" ? "50 MB" : kind === "voice" ? "10 MB" : "5 MB";
    throw new Error(`That ${kind === "voice" ? "voice note" : kind} is too large. The limit is ${limit}.`);
  }

  const extension = ({
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "audio/webm": "webm",
    "audio/mp4": "m4a",
    "audio/ogg": "ogg",
  })[mime];

  return { kind, mime, extension };
}

export function privateMessageMediaLabel(kind) {
  return kind === "photo" ? "Photo" : kind === "video" ? "Video" : kind === "voice" ? "Voice note" : "Attachment";
}

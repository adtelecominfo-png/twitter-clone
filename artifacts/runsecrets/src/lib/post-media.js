const imageExtensions = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
});

const videoExtensions = Object.freeze({
  "video/mp4": "mp4",
  "video/webm": "webm",
});

export const postMediaAccept = [
  ...Object.keys(imageExtensions),
  ...Object.keys(videoExtensions),
].join(",");

export function inspectPostMediaFile(file) {
  if (!file) return { valid: true, kind: null, extension: null };
  const extension = imageExtensions[file.type] || videoExtensions[file.type];
  if (!extension) {
    return {
      valid: false,
      message: "Choose a JPG, PNG, WebP, GIF, MP4, or WebM file.",
    };
  }
  const kind = file.type.startsWith("video/") ? "video" : "image";
  const maxSize = kind === "video" ? 50 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxSize) {
    return {
      valid: false,
      message: kind === "video" ? "Videos must be between 1 byte and 50 MB." : "Images must be between 1 byte and 5 MB.",
    };
  }
  return { valid: true, kind, extension };
}

export function isVideoPostMedia(post) {
  const path = post?.media_path || post?.media_url || "";
  return /\.(?:mp4|webm)(?:$|[?#])/i.test(path);
}

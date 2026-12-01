// Resolve previously shared UUID-style profile links after shortening a tag.
// New public handles never contain an account ID.
export function legacyProfileId(handle) {
  const match = /^(?:shadow|cosmic|velvet|echo|nova|midnight|orbit|indigo)_([a-f0-9]{32})$/.exec(handle || "");
  if (!match) return null;
  return match[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

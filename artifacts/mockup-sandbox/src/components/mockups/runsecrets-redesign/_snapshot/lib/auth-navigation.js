export function safeNextPath(value, fallback = "/") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || [...value].some((character) => character === "\\" || character.charCodeAt(0) <= 32)) return fallback;
  return value;
}

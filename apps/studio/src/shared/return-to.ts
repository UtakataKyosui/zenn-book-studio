/** A path on the studio origin; anything that could lead elsewhere falls back to the top page. */
export function safeReturnTo(value: unknown) {
  if (typeof value !== "string" || value.length > 512) return "/";
  const escapes = value.includes("\\") || value.split("").some((char) => char.charCodeAt(0) < 32);
  return value.startsWith("/") && !value.startsWith("//") && !escapes ? value : "/";
}

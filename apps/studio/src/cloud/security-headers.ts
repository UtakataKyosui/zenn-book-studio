export type CspMode = "enforce" | "report-only";

type Directives = Record<string, readonly string[]>;

// Vditor runs its icon set (dist/js/icons/ant.js) as an inline script, so the policy allows that
// file by hash. tests/cloud/security-headers.test.ts checks it against the installed Vditor.
export const vditorIconScriptHash = "sha256-qR4U4J3Ne5n0m3uNzGMB/tZ3TWJUf89OlxdXqjqALDM=";

/**
 * The embedded Zenn preview is a srcdoc frame, which inherits this policy in addition to its own
 * <meta> policy. Both must allow what the frame loads: its scripts are same-origin files, its
 * remote images are https, and its Zenn embeds come from embed.zenn.studio.
 */
export const cspDirectives: Directives = {
  "default-src": ["'self'"],
  // Wasm for the Typst compiler and the semantic search model.
  "script-src": [
    "'self'",
    `'${vditorIconScriptHash}'`,
    "'wasm-unsafe-eval'",
    "https://cdn.jsdelivr.net",
  ],
  // React and Vditor set inline style attributes.
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "font-src": ["'self'", "data:"],
  // The semantic search worker downloads its model and ONNX runtime.
  "connect-src": [
    "'self'",
    "https://huggingface.co",
    "https://*.huggingface.co",
    "https://*.hf.co",
    "https://cdn.jsdelivr.net",
  ],
  "worker-src": ["'self'", "blob:"],
  "frame-src": ["'self'", "blob:", "https://embed.zenn.studio"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
};

export const serializePolicy = (directives: Directives) =>
  Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");

const policy = serializePolicy(cspDirectives);
const clickjackingPolicy = serializePolicy({ "frame-ancestors": cspDirectives["frame-ancestors"] });

const permissionsPolicy = [
  "accelerometer",
  "camera",
  "geolocation",
  "gyroscope",
  "magnetometer",
  "microphone",
  "payment",
  "usb",
]
  .map((feature) => feature + "=()")
  .join(", ");

/** Anything but `report-only` enforces, so a typo cannot silently disable the policy. */
export const cspMode = (value: string | undefined): CspMode =>
  value === "report-only" ? "report-only" : "enforce";

/**
 * Sets the security headers on a response served over HTTPS. A response that already carries its
 * own Content-Security-Policy keeps it.
 *
 * Browsers ignore `frame-ancestors` in a report-only policy, so that mode also enforces a policy
 * with only that directive.
 */
export function applySecurityHeaders(headers: Headers, mode: CspMode) {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Strict-Transport-Security", "max-age=31536000");
  headers.set("Permissions-Policy", permissionsPolicy);
  if (headers.has("Content-Security-Policy")) return;
  if (mode === "enforce") {
    headers.set("Content-Security-Policy", policy);
    headers.delete("Content-Security-Policy-Report-Only");
  } else {
    headers.set("Content-Security-Policy", clickjackingPolicy);
    headers.set("Content-Security-Policy-Report-Only", policy);
  }
}

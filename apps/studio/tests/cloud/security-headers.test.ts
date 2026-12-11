import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "vite-plus/test";
import {
  applySecurityHeaders,
  cspDirectives,
  cspMode,
  serializePolicy,
  vditorIconScriptHash,
} from "../../src/cloud/security-headers.ts";

const policy = serializePolicy(cspDirectives);

test("enforce mode sets the Content-Security-Policy and the other security headers", () => {
  const headers = new Headers();
  applySecurityHeaders(headers, "enforce");
  assert.equal(headers.get("Content-Security-Policy"), policy);
  assert.equal(headers.get("Content-Security-Policy-Report-Only"), null);
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=31536000");
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("Referrer-Policy"), "same-origin");
  const permissions = headers.get("Permissions-Policy")!;
  for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"])
    assert.ok(permissions.includes(feature + "=()"), feature);
});

test("report-only mode reports the full policy and enforces only frame-ancestors", () => {
  const headers = new Headers();
  applySecurityHeaders(headers, "report-only");
  assert.equal(headers.get("Content-Security-Policy"), "frame-ancestors 'none'");
  assert.equal(headers.get("Content-Security-Policy-Report-Only"), policy);
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=31536000");
});

test("a response that carries its own Content-Security-Policy keeps it", () => {
  const own = "default-src 'none'; frame-ancestors 'self'";
  for (const mode of ["enforce", "report-only"] as const) {
    const headers = new Headers({ "Content-Security-Policy": own });
    applySecurityHeaders(headers, mode);
    assert.equal(headers.get("Content-Security-Policy"), own);
    assert.equal(headers.get("Content-Security-Policy-Report-Only"), null);
    assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  }
});

test("only report-only turns enforcement off", () => {
  assert.equal(cspMode(undefined), "enforce");
  assert.equal(cspMode(""), "enforce");
  assert.equal(cspMode("enforce"), "enforce");
  assert.equal(cspMode("Report-Only"), "enforce");
  assert.equal(cspMode("report-only"), "report-only");
});

test("the policy forbids framing, plugins and eval", () => {
  assert.deepEqual(cspDirectives["frame-ancestors"], ["'none'"]);
  assert.deepEqual(cspDirectives["object-src"], ["'none'"]);
  assert.deepEqual(cspDirectives["default-src"], ["'self'"]);
  assert.ok(!policy.includes("'unsafe-eval'"));
  assert.ok(!cspDirectives["script-src"].includes("'unsafe-inline'"));
  // The preview frame's remote images and Zenn embeds pass through this policy too.
  assert.ok(cspDirectives["img-src"].includes("https:"));
  assert.deepEqual(cspDirectives["frame-src"], ["'self'", "blob:", "https://embed.zenn.studio"]);
});

test("the allowed inline script is the installed Vditor icon set", () => {
  const vditor = dirname(createRequire(import.meta.url).resolve("vditor/package.json"));
  const icons = readFileSync(join(vditor, "dist/js/icons/ant.js"));
  assert.equal(
    vditorIconScriptHash,
    "sha256-" + createHash("sha256").update(icons).digest("base64"),
  );
});

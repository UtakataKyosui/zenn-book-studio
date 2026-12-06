import { ServerResponse } from "node:http";
import { mkdtempSync, rmSync, mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { copyTypstAssets } from "../scripts/typst-assets.ts";
import { cspDirectives, serializePolicy } from "../src/cloud/security-headers.ts";

const root = mkdtempSync(join(tmpdir(), "studio-e2e-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const library = openLibrary(root);
writeFileSync(
  join(root, "package.json"),
  JSON.stringify({ devDependencies: { textlint: "*", "markdownlint-cli2": "*" } }),
);
mkdirSync(join(root, "images"));
const require = createRequire(import.meta.url);
copyFileSync(
  join(require.resolve("vditor/package.json"), "../dist/images/emoji/b3log.png"),
  join(root, "images", "sample.png"),
);
library.createBook("demo", "共通の本");
const id = library.createChapter("demo", "intro", "はじめに");
const original = library.read(id);
library.save(
  id,
  original + "# 執筆テスト\n\n本文です。\n\n:::message alert\nZennの注意書き\n:::\n\n末尾です。\n",
  original,
);
const zennPort = "44311";
// Serve the online version's policy so e2e catches anything it would block. HSTS is left out
// because this server is plain HTTP, and the local version also frames the Zenn CLI preview.
const policy = serializePolicy({
  ...cspDirectives,
  "frame-src": [...cspDirectives["frame-src"], `http://127.0.0.1:${zennPort}`],
});
const writeHead = Reflect.get(ServerResponse.prototype, "writeHead") as (
  this: ServerResponse,
  ...args: unknown[]
) => ServerResponse;
ServerResponse.prototype.writeHead = function (this: ServerResponse, ...args: unknown[]) {
  this.setHeader("Content-Security-Policy", policy);
  return writeHead.apply(this, args);
} as ServerResponse["writeHead"];
process.argv = [process.execPath, "dist/server/cli.mjs", root];
// A developer's own Cloudflare sign-in must not leak into the run.
delete process.env.ZENN_STUDIO_CF_CLIENT_ID;
process.env.ZENN_STUDIO_CF_SESSION_ONLY = "1";
process.env.PORT = "44310";
process.env.ZENN_PORT = zennPort;
await copyTypstAssets(new URL("../dist/client", import.meta.url).pathname);
await import(new URL("../dist/server/cli.mjs", import.meta.url).href);

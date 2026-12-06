import { onTestFinished, test, vi } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAsset } from "../../src/server/assets.ts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readClientFile, serveClient } from "../../src/server/static.ts";

test("エディタの配信ファイルと原稿画像だけを配信し、外部へのリンクを拒否する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-assets-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "images"));
  writeFileSync(join(root, "images", "demo.png"), "fixture");
  assert.equal(readAsset("/images/demo.png", root)?.type, "image/png");
  assert.equal(readAsset("/vendor/vditor/dist/js/lute/lute.min.js", root)?.type, "text/javascript");
  assert.throws(() => readAsset("/manuscripts/.git/config", root), /配信/);
  const outside = mkdtempSync(join(tmpdir(), "studio-outside-"));
  onTestFinished(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, "secret.png"), "secret");
  symlinkSync(outside, join(root, "images", "outside"));
  assert.throws(() => readAsset("/images/outside/secret.png", root));
  assert.throws(() => readAsset("/images/../../missing.png", root), /外/);
  assert.equal(readAsset("/images/missing.png", root), null);
});

test("ビルド済み画面のファイルだけを配信する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-client-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "client", "assets"), { recursive: true });
  writeFileSync(join(root, "client", "index.html"), "<!doctype html>");
  writeFileSync(join(root, "client", "assets", "app.js"), "");
  writeFileSync(join(root, "client", "assets", "kuromojin.dict"), "dictionary");
  writeFileSync(join(root, "client", "manifest.webmanifest"), "{}");
  writeFileSync(join(root, "client", "terms.html"), "<!doctype html>");
  writeFileSync(join(root, "secret.js"), "");
  const client = join(root, "client");
  assert.equal(readClientFile("/", client)?.type, "text/html; charset=utf-8");
  assert.equal(readClientFile("/assets/app.js", client)?.type, "text/javascript");
  assert.equal(readClientFile("/assets/kuromojin.dict", client)?.type, "application/octet-stream");
  assert.equal(readClientFile("/manifest.webmanifest", client)?.type, "application/manifest+json");
  // 拡張子のないパスは、Cloudflare の静的アセットと同じく .html のファイルを返す。
  assert.equal(readClientFile("/terms", client)?.type, "text/html; charset=utf-8");
  assert.equal(readClientFile("/terms.html", client)?.type, "text/html; charset=utf-8");
  assert.equal(readClientFile("/privacy", client), null);
  assert.equal(readClientFile("/../secret", client), null);
  assert.equal(readClientFile("/../secret.js", client), null);
  assert.equal(readClientFile("/assets", client), null);
  assert.equal(readClientFile("/missing.js", client), null);
});

test("画面のパスにはindex.htmlを返し、画面ではないパスは配信しない", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-routes-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "client"), { recursive: true });
  writeFileSync(join(root, "client", "index.html"), "<!doctype html>");
  const client = join(root, "client");
  for (const path of [
    "/articles/hello",
    "/books/demo/intro",
    "/books/demo/config.yaml",
    "/settings",
  ])
    assert.equal(readClientFile(path, client)?.type, "text/html; charset=utf-8", path);
  for (const path of ["/articles", "/articles/a/b", "/books/demo", "/books/../x/y", "/unknown"])
    assert.equal(readClientFile(path, client), null, path);
});

test("ビルド済み画面が無くても、静的配信のエラーでサーバーを止めない", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-missing-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const server = createServer((req, res) => serveClient(req, res, join(root, "client"), origin));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  assert.equal((await fetch(origin + "/")).status, 500);
  assert.equal((await fetch(origin + "/missing.txt")).status, 404);
});

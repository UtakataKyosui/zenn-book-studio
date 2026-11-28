import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAsset } from "../../src/server/assets.ts";
import { readClientFile } from "../../src/server/static.ts";

test("エディタの配信ファイルと原稿画像だけを配信し、外部へのリンクを拒否する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-assets-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "images"));
  writeFileSync(join(root, "images", "demo.png"), "fixture");
  assert.equal(readAsset("/images/demo.png", root)?.type, "image/png");
  assert.equal(readAsset("/vendor/vditor/dist/js/lute/lute.min.js", root)?.type, "text/javascript");
  assert.throws(() => readAsset("/manuscripts/.git/config", root), /配信/);
  symlinkSync(join(root, ".."), join(root, "images", "outside"));
  assert.throws(() => readAsset("/images/outside/secret.png", root));
});

test("ビルド済み画面のファイルだけを配信する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-client-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "client", "assets"), { recursive: true });
  writeFileSync(join(root, "client", "index.html"), "<!doctype html>");
  writeFileSync(join(root, "client", "assets", "app.js"), "");
  writeFileSync(join(root, "secret.js"), "");
  const client = join(root, "client");
  assert.equal(readClientFile("/", client)?.type, "text/html; charset=utf-8");
  assert.equal(readClientFile("/assets/app.js", client)?.type, "text/javascript");
  assert.equal(readClientFile("/../secret.js", client), null);
  assert.equal(readClientFile("/assets", client), null);
  assert.equal(readClientFile("/missing.js", client), null);
});

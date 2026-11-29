import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary, renderBookPdf, renderZenn } from "../src/index.ts";

test("原稿を作成・更新し、Zenn HTMLと本のPDFを出力する", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const lib = openLibrary(dir);
  lib.save("books/demo/config.yaml", "title: 試し刷り\nchapters: [intro]", null);
  const id = "books/demo/intro.md";
  lib.save(id, "---\ntitle: はじめに\n---\n\n初稿", null);
  const old = lib.read(id);
  lib.save(id, old + "\n\n## 改稿\n", old);
  assert.throws(() => lib.save(id, old, old), /更新/);
  assert.deepEqual(lib.list(), ["books/demo/config.yaml", id]);
  assert.match(await renderZenn(lib.read(id)), /<h2/);
  assert.equal(
    Buffer.from(await renderBookPdf(lib, "demo"))
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
});

test("BOM・CRLF付きのYAMLヘッダーもHTMLから除く", async () => {
  const body = "本文\n";
  const expected = await renderZenn(body);
  for (const newline of ["\n", "\r\n"]) {
    for (const bom of ["", "\uFEFF"]) {
      assert.equal(
        await renderZenn(bom + ["---", "title: T", "---", ""].join(newline) + body),
        expected,
      );
    }
  }
});

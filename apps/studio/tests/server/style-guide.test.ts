import { onTestFinished, expect, test } from "vite-plus/test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readStyleGuide } from "../../src/server/style-guide-file.ts";
import { styleGuide, styleGuideStatus } from "../../src/shared/style-guide.ts";

const encode = (text: string) => new TextEncoder().encode(text);

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "studio-style-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("a style guide is capped at 4,000 characters without splitting surrogate pairs", () => {
  expect(styleGuide(encode("\n「です・ます」調で書く\r\n"))).toEqual({
    text: "「です・ます」調で書く",
    length: 11,
    truncated: false,
  });
  const long = styleGuide(encode("あ".repeat(3_999) + "🍣🍣"))!;
  expect(long.text).toBe("あ".repeat(3_999) + "🍣");
  expect(long).toMatchObject({ length: 4_001, truncated: true });
  expect(styleGuide(encode("x".repeat(4_000)))).toMatchObject({ truncated: false });
  expect(styleGuide(encode(" \n"))).toBeNull();
  expect(styleGuideStatus(null)).toEqual({ available: false, length: 0, truncated: false });
  expect(() => styleGuide(new Uint8Array([0xff]))).toThrow("UTF-8");
});

test("the local style guide is read from the manuscript root without following links", () => {
  const root = workspace();
  expect(readStyleGuide(root)).toBeNull();
  writeFileSync(join(root, ".zenn-studio"), "");
  expect(readStyleGuide(root)).toBeNull();
  rmSync(join(root, ".zenn-studio"));
  mkdirSync(join(root, ".zenn-studio"));
  expect(readStyleGuide(root)).toBeNull();
  writeFileSync(join(root, ".zenn-studio", "style.md"), "製品名は Zenn と書く");
  expect(readStyleGuide(root)?.text).toBe("製品名は Zenn と書く");

  const outside = workspace();
  writeFileSync(join(outside, "style.md"), "外部のルール");
  const linkedDirectory = workspace();
  symlinkSync(outside, join(linkedDirectory, ".zenn-studio"));
  expect(() => readStyleGuide(linkedDirectory)).toThrow("リンク");
  const linkedFile = workspace();
  mkdirSync(join(linkedFile, ".zenn-studio"));
  symlinkSync(join(outside, "style.md"), join(linkedFile, ".zenn-studio", "style.md"));
  expect(() => readStyleGuide(linkedFile)).toThrow("リンク");

  writeFileSync(join(root, ".zenn-studio", "style.md"), "x".repeat(1024 * 1024 + 1));
  expect(() => readStyleGuide(root)).toThrow("大きすぎます");
});

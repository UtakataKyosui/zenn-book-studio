import { onTestFinished, expect, test } from "vite-plus/test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRepositoryLint } from "../../src/server/repository-lint-file.ts";
import { maxLintManifestBytes } from "../../src/shared/repository-lint.ts";

test("reads the root manifest without following symlinks or reading oversized files", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-lint-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "package.json");
  const manifest = '{"devDependencies":{"textlint":"*","markdownlint-cli2":"*"}}';
  expect(readRepositoryLint(root)).toEqual({ markdownlint: false, textlint: false });
  writeFileSync(path, manifest);
  expect(readRepositoryLint(root)).toEqual({ markdownlint: true, textlint: true });
  writeFileSync(path, " ".repeat(maxLintManifestBytes + 1));
  expect(readRepositoryLint(root)).toEqual({ markdownlint: false, textlint: false });
  rmSync(path);
  writeFileSync(join(root, "linked.json"), manifest);
  symlinkSync(join(root, "linked.json"), path);
  expect(readRepositoryLint(root)).toEqual({ markdownlint: false, textlint: false });
});

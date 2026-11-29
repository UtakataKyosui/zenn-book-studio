import { expect, test } from "vite-plus/test";
import { maxLintManifestBytes, repositoryLint } from "../src/shared/repository-lint.ts";

test.each(["dependencies", "devDependencies", "optionalDependencies"])(
  "detects each tool independently in %s",
  (group) => {
    for (const name of ["markdownlint", "markdownlint-cli", "markdownlint-cli2"]) {
      expect(repositoryLint(JSON.stringify({ [group]: { [name]: "^1.0.0" } }))).toEqual({
        markdownlint: true,
        textlint: false,
      });
    }
    expect(repositoryLint(JSON.stringify({ [group]: { textlint: "^15.0.0" } }))).toEqual({
      markdownlint: false,
      textlint: true,
    });
  },
);

test.each([
  null,
  "{",
  "null",
  "[]",
  '{"scripts":{"lint":"textlint"}}',
  '{"devDependencies":{"textlint-rule-prh":"*"}}',
  '{"dependencies":{"textlint":false,"markdownlint":""}}',
  " ".repeat(maxLintManifestBytes + 1),
])("does not enable tools for an absent or unusable declaration", (manifest) => {
  expect(repositoryLint(manifest)).toEqual({ markdownlint: false, textlint: false });
});

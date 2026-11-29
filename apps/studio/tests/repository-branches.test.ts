import { expect, test } from "vite-plus/test";
import { branchPage, validBranch } from "../src/shared/repository-branches.ts";

test.each(["main", "feature/draft", "draft-1.2", "執筆/第1章"])(
  "accepts remote branch %s",
  (value) => {
    expect(validBranch(value)).toBe(true);
  },
);
test.each([
  "",
  "HEAD",
  "@",
  "-other",
  "a..b",
  "a@{1}",
  "a//b",
  "/main",
  "main/",
  ".hidden",
  "draft.lock",
  "a/.b",
  "a b",
  "a\nb",
  "a[b",
  "a\\b",
  "a~b",
  "a?b",
  "a^b",
  "a:b",
])("rejects ref expressions and invalid branch %s", (value) => {
  expect(validBranch(value)).toBe(false);
});
test("validates and paginates branch responses", () => {
  expect(branchPage([{ name: "feature/draft" }], 1)).toEqual({
    branches: ["feature/draft"],
    nextPage: null,
  });
  expect(
    branchPage(
      Array.from({ length: 100 }, (_, index) => ({ name: `branch-${index}` })),
      2,
    ).nextPage,
  ).toBe(3);
  expect(() => branchPage([{ name: null }], 1)).toThrow();
  expect(branchPage([{ name: "HEAD" }, { name: "main" }], 1).branches).toEqual(["main"]);
});

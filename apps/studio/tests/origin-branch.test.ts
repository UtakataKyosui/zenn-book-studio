import { expect, test } from "vite-plus/test";
import { originBranch } from "../src/shared/origin-branch.ts";

const commits = (...shas: string[]) => shas.map((sha) => ({ sha }));

test("the oldest commit that touched the file decides the branch of its pull request", async () => {
  const paths: string[] = [];
  const get = async (path: string) => {
    paths.push(path);
    if (path.startsWith("/commits?")) return commits("newest", "added");
    return [{ head: { ref: "article/draft" }, merged_at: "2026-12-01T00:00:00Z" }];
  };
  expect(await originBranch(get, "main", "articles/draft.md")).toBe("article/draft");
  expect(paths).toEqual([
    "/commits?sha=main&path=articles%2Fdraft.md&per_page=100&page=1",
    "/commits/added/pulls",
  ]);
});

test("follows commit pages to the first commit", async () => {
  const get = async (path: string) => {
    if (path.endsWith("&page=1")) return commits(...Array.from({ length: 100 }, (_, i) => `c${i}`));
    if (path.endsWith("&page=2")) return commits("first");
    return [{ head: { ref: "book/guide" }, merged_at: null }];
  };
  expect(await originBranch(get, "feature/x", "books/guide/config.yaml")).toBe("book/guide");
});

test("takes the earliest merged pull request when a branch chain returns several", async () => {
  const get = async (path: string) =>
    path.startsWith("/commits?")
      ? commits("added")
      : [
          { head: { ref: "work" }, merged_at: "2026-12-03T00:00:00Z" },
          { head: { ref: "article/x" }, merged_at: "2026-12-01T00:00:00Z" },
        ];
  expect(await originBranch(get, "main", "articles/a.md")).toBe("article/x");
});

test("prefers a merged pull request over an open one", async () => {
  const get = async (path: string) =>
    path.startsWith("/commits?")
      ? commits("added")
      : [
          { head: { ref: "open-one" }, merged_at: null },
          { head: { ref: "merged-one" }, merged_at: "2026-12-01T00:00:00Z" },
        ];
  expect(await originBranch(get, "main", "articles/a.md")).toBe("merged-one");
});

test("is null for a direct commit, a missing file, and an overlong history", async () => {
  expect(
    await originBranch(
      async (path) => (path.startsWith("/commits?") ? commits("direct") : []),
      "main",
      "articles/a.md",
    ),
  ).toBeNull();
  expect(await originBranch(async () => [], "main", "articles/a.md")).toBeNull();
  expect(
    await originBranch(
      async () => commits(...Array.from({ length: 100 }, (_, i) => `c${i}`)),
      "main",
      "articles/a.md",
    ),
  ).toBeNull();
});

test.each(["articles/a/b.md", "books/guide/intro.md", "../articles/a.md", "package.json"])(
  "rejects %s before asking GitHub",
  async (id) => {
    await expect(
      originBranch(async () => Promise.reject(Error("called")), "main", id),
    ).rejects.toThrow("原稿のパスが正しくありません");
  },
);

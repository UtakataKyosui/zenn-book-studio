import { expect, test } from "vite-plus/test";
import { publishedDate } from "../src/shared/published-date.ts";

const id = "articles/post.md";
const commit = (sha: string, date: string) => ({ sha, commit: { committer: { date } } });
const change = (patch: string) => ({ files: [{ filename: id, patch }] });

function history(patches: Record<string, string>, order: string[]) {
  const dates: Record<string, string> = {
    c1: "2026-01-01T00:00:00Z",
    c2: "2026-02-01T00:00:00Z",
    c3: "2026-03-01T00:00:00Z",
  };
  return async (path: string) =>
    path.startsWith("/commits?")
      ? order.map((sha) => commit(sha, dates[sha]!))
      : change(patches[path.split("/")[2]!.split("?")[0]!] ?? "");
}

test("published が true になった最初のコミットの日付を返す", async () => {
  const get = history(
    {
      c1: "@@\n+published: false\n",
      c2: "@@\n-published: false\n+published: true\n",
      c3: "@@\n-published: true\n+published: true\n+title: x\n",
    },
    ["c3", "c2", "c1"],
  );
  expect(await publishedDate(get, "main", id)).toBe("2026-02-01T00:00:00Z");
});

test("追加時から published: true なら追加のコミットの日付", async () => {
  const get = history({ c1: "@@\n+---\n+published: true\n+---\n" }, ["c1"]);
  expect(await publishedDate(get, "main", id)).toBe("2026-01-01T00:00:00Z");
});

test("一度も公開していなければ null", async () => {
  const get = history({ c1: "+published: false" }, ["c1"]);
  expect(await publishedDate(get, "main", id)).toBeNull();
  expect(await publishedDate(async () => [], "main", id)).toBeNull();
});

test("原稿以外のパスは GitHub に問い合わせず拒否する", async () => {
  await expect(
    publishedDate(async () => Promise.reject(Error("called")), "main", "../package.json"),
  ).rejects.toThrow("原稿のパスが正しくありません");
});

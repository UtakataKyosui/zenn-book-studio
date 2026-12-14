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
  return async (path: string) => {
    if (path.startsWith("/commits?")) return order.map((sha) => commit(sha, dates[sha]!));
    if (path.startsWith("/contents/")) {
      const patch = patches[path.split("ref=")[1]!] ?? "";
      const published = /\+published: true/.test(patch);
      return {
        encoding: "base64",
        content: Buffer.from(`---\npublished: ${published}\n---\n`).toString("base64"),
      };
    }
    return change(patches[path.split("/")[2]!.split("?")[0]!] ?? "");
  };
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

test("本文に例として加えた published: true は公開とみなさず、frontmatter を見る", async () => {
  const contents: Record<string, string> = {
    c1: "---\npublished: false\n---\n```yaml\npublished: true\n```\n",
    c2: "---\npublished: true\n---\n```yaml\npublished: true\n```\n",
  };
  const dates: Record<string, string> = { c1: "2026-01-01T00:00:00Z", c2: "2026-02-01T00:00:00Z" };
  const get = async (path: string) => {
    if (path.startsWith("/commits?")) return [commit("c2", dates.c2!), commit("c1", dates.c1!)];
    if (path.startsWith("/contents/")) {
      const sha = path.split("ref=")[1]!;
      return { encoding: "base64", content: Buffer.from(contents[sha]!).toString("base64") };
    }
    return change("+published: true\n");
  };
  expect(await publishedDate(get, "main", id)).toBe("2026-02-01T00:00:00Z");
});

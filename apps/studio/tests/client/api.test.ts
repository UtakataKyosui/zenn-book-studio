import { afterEach, expect, test, vi } from "vite-plus/test";
import { api, workspaceApi } from "../../src/client/lib/api.ts";
import { workspaceHeader, workspaceId } from "../../src/shared/workspace.ts";

afterEach(() => vi.unstubAllGlobals());

test("保存先はタブごとに固定し、読み込みと原稿の更新に同じ条件を送る", async () => {
  const session = { login: "author", repo: "author/book", branch: "feature/下書き" };
  const draft = workspaceId(session);
  const main = workspaceId({ ...session, branch: "main" });
  const first = workspaceApi(draft);
  const second = workspaceApi(main);
  const requests: Headers[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    requests.push(new Headers(init?.headers));
    return new Response("原稿");
  });
  const original = await first.read("articles/test.md");
  await second.createBook("test", "本");
  await first.write("articles/test.md", "変更", original);
  await first.deleteChapter("test", "intro", original);
  await second.renameBook("test", "new");
  await api.selectRepository("author/book", "main");
  expect(requests.map((headers) => headers.get(workspaceHeader))).toEqual([
    draft,
    main,
    draft,
    draft,
    main,
    null,
  ]);
  expect(requests[2]?.get("Content-Type")).toBe("application/json");
});

function respond(response: Response) {
  const fetch = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

test("サーバーのエラー本文をそのままエラーメッセージにする", async () => {
  respond(new Response("同じ章が目次に登録されています", { status: 409 }));
  await expect(api.createChapter("demo", "intro", "章")).rejects.toThrow(
    /^同じ章が目次に登録されています$/,
  );
});

test("応答がAPI定義と合わなければ日本語のエラーにする", async () => {
  respond(Response.json({ files: "books/demo/config.yaml", zenn: "" }));
  await expect(api.library()).rejects.toThrow("サーバーからの応答の形式が正しくありません");
});

test("検証済みの応答を返し、クエリを符号化して送る", async () => {
  const fetch = respond(Response.json({ id: "books/demo/intro.md", source: "# 章" }));
  expect(await api.preview("books/demo/config.yaml")).toEqual({
    id: "books/demo/intro.md",
    source: "# 章",
  });
  expect(fetch).toHaveBeenCalledWith("/api/preview?id=books%2Fdemo%2Fconfig.yaml", undefined);
});

test("セッションAPIのないローカルCLIではセッションをnullにする", async () => {
  respond(new Response("Not found", { status: 404 }));
  expect(await api.session()).toBeNull();
});

test("通信に失敗したら日本語のエラーにする", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await expect(api.read("articles/a.md")).rejects.toThrow("サーバーに接続できませんでした");
});

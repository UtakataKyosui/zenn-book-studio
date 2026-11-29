import { afterEach, expect, test, vi } from "vite-plus/test";
import { api } from "../../src/client/lib/api.ts";

afterEach(() => vi.unstubAllGlobals());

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

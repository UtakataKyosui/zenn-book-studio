import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { createStudioHandler } from "../../src/server/handler.ts";

async function start() {
  const root = mkdtempSync(join(tmpdir(), "studio-api-"));
  const library = openLibrary(root);
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const handle = createStudioHandler({ library, origin, zennUrl: "http://127.0.0.1:1" });
  server.on("request", async (req, res) => {
    if (!(await handle(req, res))) {
      res.writeHead(418);
      res.end();
    }
  });
  onTestFinished(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const call = (path: string, init: RequestInit = {}) => fetch(origin + path, init);
  const post = (
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string> = { Origin: origin },
  ) =>
    call(path, {
      method,
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...headers },
    });
  return { library, origin, call, post };
}

test("APIで本と章を作成し、楽観的排他で原稿を保存する", async () => {
  const { library, call, post } = await start();
  assert.equal((await post("POST", "/api/books", { slug: "demo", title: "本" })).status, 200);
  const { id } = (await (
    await post("POST", "/api/chapters", { slug: "demo", chapter: "intro", title: "章" })
  ).json()) as { id: string };
  assert.equal(id, "books/demo/intro.md");
  assert.deepEqual(((await (await call("/api/library")).json()) as { files: string[] }).files, [
    "books/demo/config.yaml",
    id,
  ]);
  const original = await (await call("/api/source?id=" + id)).text();
  assert.equal(
    (await post("PUT", "/api/source?id=" + id, { source: original + "本文", original })).status,
    200,
  );
  const stale = await post("PUT", "/api/source?id=" + id, { source: "上書き", original });
  assert.equal(stale.status, 400);
  assert.match(await stale.text(), /更新/);
  assert.equal(library.read(id), original + "本文");
});

test("別オリジン・JSON以外・別ホストからの要求を拒否し、API以外は呼び出し元へ渡す", async () => {
  const { library, origin, call, post } = await start();
  assert.equal(
    (
      await post(
        "PUT",
        "/api/source?id=articles/a.md",
        { source: "x", original: null },
        { Origin: "http://evil.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call("/api/source?id=articles/a.md", {
        method: "PUT",
        body: "{}",
        headers: { Origin: origin, "Content-Type": "text/plain" },
      })
    ).status,
    403,
  );
  assert.deepEqual(library.list(), []);
  assert.equal((await call("/api/unknown")).status, 404);
  assert.equal((await call("/index.html")).status, 418);
  // fetch() cannot override Host, so send this request with node:http.
  const url = new URL(origin);
  const response = await new Promise<number>((resolve, reject) => {
    request(
      {
        host: url.hostname,
        port: url.port,
        path: "/api/library",
        headers: { Host: "attacker.example" },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode!);
      },
    )
      .on("error", reject)
      .end();
  });
  assert.equal(response, 403);
});

test("存在しない原稿画像は絶対パスを含まない404を返す", async () => {
  const { call, library } = await start();
  for (const path of ["/images/missing.png", "/manuscripts/books/demo/missing.png"]) {
    const response = await call(path);
    assert.equal(response.status, 404);
    const body = await response.text();
    assert.equal(body, "ファイルが見つかりません");
    assert.ok(!body.includes(library.root));
  }
  assert.equal((await call("/manuscripts/secret.txt")).status, 400);
});

test("型の合わないリクエストボディを日本語の理由つき400で拒否し、何も書き込まない", async () => {
  const { library, post } = await start();
  const cases: [string, string, unknown, RegExp][] = [
    ["POST", "/api/books", { slug: "demo", title: 1 }, /本のIDとタイトル/],
    ["POST", "/api/chapters", { slug: "demo", title: "章" }, /本・章のIDとタイトル/],
    ["PUT", "/api/source?id=articles/a.md", { source: "x" }, /本文と保存前の原稿/],
    ["PUT", "/api/source?id=articles/a.md", { source: 1, original: null }, /本文と保存前の原稿/],
  ];
  for (const [method, path, body, message] of cases) {
    const response = await post(method, path, body);
    assert.equal(response.status, 400);
    assert.match(await response.text(), message);
  }
  assert.deepEqual(library.list(), []);
});

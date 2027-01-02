// 集めた同梱物だけで、起動、一覧、プレビュー、PDF が動くことを確かめます。
// 引数: 同梱物のディレクトリ。Linux の CI では isolated.sh を通し、通信とシステムのフォントがない状態で動かします。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const runtime = resolve(process.argv[2] ?? "src-tauri/runtime");
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
const [port, zennPort] = [await freePort(), await freePort()];
const get = (path, at = port) => fetch(`http://127.0.0.1:${at}${path}`);
async function until(what, check) {
  for (let i = 0; i < 300; i++) {
    if (await check().catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`時間切れ: ${what}`);
}

for (const file of [
  "NODE_LICENSE.txt",
  "fonts/LICENSE",
  "app/LICENSE",
  "app/node_modules/zenn-cli",
])
  assert.ok(existsSync(join(runtime, file)), `${file} がありません`);

const manuscripts = mkdtempSync(join(tmpdir(), "desktop-runtime-"));
mkdirSync(join(manuscripts, "books/demo"), { recursive: true });
writeFileSync(join(manuscripts, "books/demo/config.yaml"), "title: 本\nchapters: [intro]\n");
writeFileSync(join(manuscripts, "books/demo/intro.md"), "---\ntitle: 章\n---\n\n日本語の本文\n");

const server = spawn(
  join(runtime, process.platform === "win32" ? "node.exe" : "node"),
  [join(runtime, "app/dist/server/cli.mjs"), manuscripts],
  {
    // 手元の Node.js や設定に頼っていないことを確かめるため、環境変数を引き継ぎません。
    env: {
      STUDIO_DESKTOP: "1",
      STUDIO_FONT_DIR: join(runtime, "fonts"),
      PORT: String(port),
      ZENN_PORT: String(zennPort),
      ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
    },
    stdio: ["pipe", "inherit", "inherit"],
  },
);
try {
  await until("サーバーの起動", async () => (await get("/")).ok);
  const library = await (await get("/api/library")).json();
  assert.ok(library.files.includes("books/demo/intro.md"));
  const pdf = await get("/api/book.pdf?book=demo");
  assert.equal(pdf.status, 200, await pdf.clone().text());
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  await until("プレビューの起動", async () => (await get("/books/demo", zennPort)).ok);
  server.stdin.end();
  await until("終了", async () => server.exitCode !== null);
  await until("プレビューの終了", () =>
    get("/", zennPort).then(
      () => false,
      () => true,
    ),
  );
  console.log("同梱物だけで動きました");
} finally {
  // SIGKILL ではプレビューが残るので、標準入力を閉じて終わらせます。
  server.stdin.end();
  await until("終了", async () => server.exitCode !== null || server.signalCode !== null);
  rmSync(manuscripts, { recursive: true, force: true });
}

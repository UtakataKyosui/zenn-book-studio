import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { desktopOptions, stopWithParent } from "../../src/server/desktop.ts";
import { serveClient } from "../../src/server/static.ts";

// The client's Node.js polyfills replace `process` in tests; the children need the real one.
const { env: realEnv, execPath: node } = createRequire(import.meta.url)(
  "node:process",
) as typeof process;
const cli = fileURLToPath(new URL("../../src/server/cli.ts", import.meta.url));
let dir = "";
const started: ChildProcess[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "studio-desktop-"));
  mkdirSync(join(dir, "books/demo"), { recursive: true });
  writeFileSync(join(dir, "books/demo/config.yaml"), "title: 本\nchapters: [intro]\n");
  writeFileSync(join(dir, "books/demo/intro.md"), "---\ntitle: 章\n---\n\n本文\n");
});
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
const answers = (port: number) =>
  fetch(`http://127.0.0.1:${port}/`).then(
    () => true,
    () => false,
  );
const session = async (port: number) =>
  (await (await fetch(`http://127.0.0.1:${port}/api/session`)).json()) as { mcp?: unknown };

/** Starts the real CLI under a parent that holds its stdin, as the desktop app does. */
async function startUnderParent(env: Record<string, string>) {
  const [port, zennPort] = [await freePort(), await freePort()];
  const parent = spawn(
    node,
    [
      "-e",
      `require("node:child_process").spawn(process.execPath, ${JSON.stringify([cli, dir])}, { stdio: ["pipe", "ignore", "ignore"] }); setInterval(() => {}, 1000)`,
    ],
    {
      env: { ...realEnv, ...env, PORT: String(port), ZENN_PORT: String(zennPort) },
      stdio: "ignore",
    },
  );
  started.push(parent);
  await vi.waitFor(async () => expect(await answers(port)).toBe(true), 20_000);
  await vi.waitFor(async () => expect(await answers(zennPort)).toBe(true), 20_000);
  return { parent, port, zennPort };
}

test("環境変数がなければ、コマンド版の動きを変えない", () => {
  expect(desktopOptions({})).toEqual({ desktop: false, fontPaths: [] });
  expect(desktopOptions({ STUDIO_DESKTOP: "1", STUDIO_FONT_DIR: "/fonts" })).toEqual({
    desktop: true,
    fontPaths: ["/fonts"],
  });
});

test("標準入力が閉じたときだけ止まる", async () => {
  const stdin = new PassThrough();
  const stop = vi.fn();
  stopWithParent(stdin, stop);
  stdin.write("まだ開いている");
  await new Promise((resolve) => setImmediate(resolve));
  expect(stop).not.toHaveBeenCalled();
  stdin.end();
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
});

test("アプリが強制終了されても、サーバーとプレビューが残らない", { timeout: 60_000 }, async () => {
  const { parent, port, zennPort } = await startUnderParent({ STUDIO_DESKTOP: "1" });
  expect((await session(port)).mcp).toBeUndefined();
  parent.kill("SIGKILL");
  await vi.waitFor(
    async () => expect([await answers(port), await answers(zennPort)]).toEqual([false, false]),
    10_000,
  );
});

test("コマンドから起動したときは、標準入力が閉じていても動く", { timeout: 60_000 }, async () => {
  const [port, zennPort] = [await freePort(), await freePort()];
  const server = spawn(node, [cli, dir], {
    env: { ...realEnv, PORT: String(port), ZENN_PORT: String(zennPort) },
    stdio: "ignore",
  });
  started.push(server);
  await vi.waitFor(async () => expect(await answers(port)).toBe(true), 20_000);
  expect((await session(port)).mcp).toBeDefined();
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await answers(port)).toBe(true);
  server.kill("SIGTERM");
  await vi.waitFor(async () => expect(await answers(zennPort)).toBe(false), 10_000);
});

test("アプリには Service Worker を渡さない", async () => {
  const client = join(dir, "client");
  mkdirSync(client);
  writeFileSync(join(client, "sw.js"), "");
  writeFileSync(join(client, "app.js"), "");
  const status = async (serviceWorker: boolean | undefined, path: string) => {
    const server = createHttpServer((req, res) =>
      serveClient(req, res, client, "http://127.0.0.1", serviceWorker),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    await response.arrayBuffer();
    server.close();
    return response.status;
  };
  expect(await status(undefined, "/sw.js")).toBe(200);
  expect(await status(false, "/sw.js")).toBe(404);
  expect(await status(false, "/app.js")).toBe(200);
});

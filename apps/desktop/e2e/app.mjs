// アプリを起動し、WebDriver で画面を操作します（Linux だけ）。
// tauri-driver と WebKitWebDriver が必要です。表示先は xvfb-run などで用意します。
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const desktop = fileURLToPath(new URL("..", import.meta.url));
export const binary =
  process.env.DESKTOP_BINARY ?? join(desktop, "src-tauri/target/debug/zenn-book-desktop");
export const PORT = 43117;

export const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

export async function until(what, check, seconds = 20) {
  const deadline = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(100);
  }
  throw new Error(`時間切れ: ${what}`, { cause: last });
}

function alive(pid) {
  try {
    // 親が終了を受け取るまでのゾンビは、終わったものとして扱います。
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

/** 手元の設定に触れないように、ホームと原稿を一時ディレクトリに作ります。 */
export function sandbox() {
  const home = mkdtempSync(join(tmpdir(), "desktop-e2e-"));
  const manuscripts = (name, text) => {
    const book = join(home, name, "books/demo");
    mkdirSync(book, { recursive: true });
    writeFileSync(join(book, "config.yaml"), `title: ${name}の本\nchapters: [intro]\n`);
    writeFileSync(join(book, "intro.md"), `---\ntitle: ${name}の章\n---\n\n${text}\n`);
    return join(home, name);
  };
  const settings = join(home, "config/io.github.utakatakyosui.zenn-book-studio/settings.json");
  const remember = (folder) => {
    mkdirSync(join(settings, ".."), { recursive: true });
    writeFileSync(settings, JSON.stringify({ folder }));
  };
  return {
    home,
    manuscripts,
    remember,
    chapter: (folder) => readFileSync(join(folder, "books/demo/intro.md"), "utf8"),
    // WebView のプロセスが、少し遅れてキャッシュを書き終えることがあります。
    dispose: () => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
  };
}

export async function launch({ home }) {
  const [port, native] = [await freePort(), await freePort()];
  // 本物のブラウザーの代わりに、開こうとした URL を記録します。
  const bin = join(home, "bin");
  mkdirSync(bin, { recursive: true });
  for (const name of ["xdg-open", "gio", "gnome-open", "kde-open"])
    writeFileSync(join(bin, name), `#!/bin/sh\necho "$@" >> '${home}/opened'\n`, { mode: 0o755 });
  const appEnv = {
    PATH: `${bin}:${process.env.PATH}`,
    ZENN_BOOK_RUNTIME: join(desktop, "src-tauri/runtime"),
    HOME: home,
    XDG_CONFIG_HOME: join(home, "config"),
    XDG_DATA_HOME: join(home, "data"),
    XDG_CACHE_HOME: join(home, "cache"),
    GTK_USE_PORTAL: "0",
  };
  const driver = spawn("tauri-driver", ["--port", String(port), "--native-port", String(native)], {
    env: { ...process.env, ...appEnv },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const call = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      ...(body && { body: JSON.stringify(body) }),
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`${path}: ${value?.error}: ${value?.message}`);
    return value;
  };
  const { sessionId } = await until("WebDriver", () =>
    call("POST", "/session", {
      capabilities: { alwaysMatch: { "tauri:options": { application: binary } } },
    }),
  );
  const session = (method, path, body) => call(method, `/session/${sessionId}${path}`, body);
  const script = (body, ...args) => session("POST", "/execute/sync", { script: body, args });
  const pid = Number(execFileSync("pgrep", ["-n", "-f", binary]).toString().trim());
  return {
    pid,
    env: appEnv,
    script,
    /** 結果を `done` で返す非同期のスクリプトです。 */
    scriptAsync: (body, ...args) => session("POST", "/execute/async", { script: body, args }),
    url: () => session("GET", "/url"),
    /** 押せるようになるのを待って押します。 */
    click: (selector) =>
      until(selector, () =>
        script(
          `const target = document.querySelector(arguments[0]);
           if (!target || target.disabled) return false;
           target.click();
           return true;`,
          selector,
        ),
      ),
    text: () => script("return document.body.innerText"),
    screenshot: async (path) =>
      writeFileSync(path, Buffer.from(await session("GET", "/screenshot"), "base64")),
    editorOpen: () =>
      until("編集画面", async () => (await session("GET", "/url")).includes(`:${PORT}`)),
    close: async () => {
      await session("DELETE", "").catch(() => {});
      // 先にドライバーを止めると、アプリが残ることがあります。
      await until("アプリの終了", () => !alive(pid), 5).catch(() => process.kill(pid, "SIGKILL"));
      driver.kill();
    },
  };
}

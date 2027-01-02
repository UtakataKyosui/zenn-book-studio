// openspec の desktop-app のシナリオを、本物のウィンドウで確かめます。
// 先に `pnpm moon run desktop:runtime` と `cargo build` を実行し、e2e/run.sh から動かします。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, test as nodeTest } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { PORT, binary, launch, sandbox, until } from "./app.mjs";

const test = (name, body) => nodeTest(name, { timeout: 60_000 }, body);
const run = (command, ...args) => {
  try {
    return execFileSync(command, args, { stdio: ["ignore", "pipe", "ignore"] }).toString();
  } catch {
    return "";
  }
};
/** サーバーとプレビューのプロセスです。 */
const servers = () =>
  run("pgrep", "-f", "runtime/node .*runtime/app").trim().split("\n").filter(Boolean);
const windows = () =>
  run("wmctrl", "-l")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => ({ id: line.split(/\s+/)[0], title: line.split(/\s+/).slice(3).join(" ") }));
const answering = () =>
  fetch(`http://127.0.0.1:${PORT}/`).then(
    () => true,
    () => false,
  );

/** アプリが開いたダイアログを待ち、前面に出します。 */
async function dialog(title = "") {
  const found = await until(`ダイアログ ${title}`, () =>
    windows().find((w, index) => index > 0 && w.title.includes(title)),
  );
  run("wmctrl", "-i", "-a", found.id);
  await sleep(400);
  return found;
}
const gone = ({ id }) => until("ダイアログが閉じる", () => !windows().some((w) => w.id === id));
const keys = (...names) => run("xdotool", "key", "--clearmodifiers", ...names);
/** GTK のダイアログは、最後に足したボタンから左へ Tab で移ります。 */
async function press(button, title) {
  const shown = await dialog(title);
  // Escape は取り消し、Return は既定の操作です。
  keys(button === "cancel" ? "Escape" : "Return");
  await gone(shown);
}
async function choosePath(path, title) {
  const shown = await dialog(title);
  // 保存の画面では名前の欄に、フォルダーの画面では Ctrl+L で開く場所の欄に入力します。
  keys(path.endsWith(".pdf") ? "ctrl+a" : "ctrl+l");
  run("xdotool", "type", "--delay", "5", path);
  await sleep(300);
  // 入力の補完が足した分を消してから決めます。
  keys("Delete");
  keys("Return");
  await gone(shown);
}
const closeWindow = () => run("wmctrl", "-i", "-c", windows()[0].id);

let box;
let app;
beforeEach(() => {
  box = sandbox();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  await until("後始末", () => servers().length === 0).catch((error) => {
    error.message += `\n${run("ps", "-o", "pid,ppid,args", "-p", servers().join(","))}`;
    throw error;
  });
  box.dispose();
});

async function openChapter() {
  await app.editorOpen();
  await app.click('[data-dashboard-id="books/demo/config.yaml"]');
  const chapter = '[data-id="books/demo/intro.md"]';
  // 読み込み中の操作は無視されます。画面が切り替わる瞬間に押すと届かないので、選ばれるまで押します。
  await until("章の選択", async () => {
    if (await app.script(`return !!document.querySelector('${chapter}[aria-current]')`))
      return true;
    await app.click(chapter);
    await sleep(500);
  });
  await until("エディタ", () =>
    app.script(`return !!document.querySelector('.vditor-wysiwyg [contenteditable="true"] p')`),
  ).catch(async (error) => {
    error.message += `\n画面: ${await app.text()}`;
    throw error;
  });
}
/** 本文の末尾に、キー入力で書き足します。 */
async function type(text) {
  await app.script(
    `
    const root = document.querySelector('.vditor-wysiwyg [contenteditable="true"]');
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root.querySelector("p:last-of-type"));
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.execCommand("insertText", false, arguments[0]);`,
    text,
  );
  await until("入力の反映", async () => (await app.text()).includes(text));
}
const body = () =>
  app.script(`return document.querySelector('.vditor-wysiwyg [contenteditable="true"]').innerText`);
async function save(folder, text) {
  await app.click("#save");
  await until("保存", async () => {
    if (box.chapter(folder).includes(text)) return true;
    // 保存前チェックが指摘を出したときは、そのまま保存します。
    await app.script(`
      const dialog = document.querySelector('[role="dialog"]');
      [...(dialog?.querySelectorAll("button") ?? [])].find((b) => /^(そのまま)?保存/.test(b.innerText))?.click();`);
  });
}

test("通信なしで、編集、保存、プレビュー、PDF の保存まで進める", async () => {
  const folder = box.manuscripts("first", "最初の本文");
  box.remember(folder);
  app = await launch(box);
  await openChapter();
  await type("書き足しました");
  await save(folder, "書き足しました");

  await app.click("#print");
  await until("PDF の表示", () =>
    app.script(`return document.querySelector("#preview, #side-preview")?.src.startsWith("blob:")`),
  );
  await app.click("#download");
  const target = join(box.home, "out.pdf");
  await choosePath(target, "PDF");
  await until("PDF の書き込み", () => existsSync(target));
  assert.equal(readFileSync(target).subarray(0, 5).toString(), "%PDF-");
});

test("未保存のまま閉じると確かめ、取り消すと続きを書ける", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await openChapter();
  await type("まだ保存していない");

  closeWindow();
  await press("cancel");
  await until("入力の再開", () => app.script("return !document.documentElement.inert"));
  await type("続き");
  assert.match(await body(), /まだ保存していない/);

  closeWindow();
  await press("ok");
  await until("終了", () => servers().length === 0);
  await until("ポートが空く", async () => !(await answering()));
});

test("保存済みなら、確かめずに終わる", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await openChapter();
  closeWindow();
  await until("終了", () => servers().length === 0 && windows().length === 0);
});

test("サーバーが止まっても、編集中の内容を残して再起動できる", async () => {
  const folder = box.manuscripts("first", "最初の本文");
  box.remember(folder);
  app = await launch(box);
  await openChapter();
  await type("止まる前に書いた");

  run("pkill", "-KILL", "-f", "runtime/app/dist/server/cli.mjs");
  await press("ok");
  await until("サーバーの再起動", answering);
  assert.match(await body(), /止まる前に書いた/);
  await save(folder, "止まる前に書いた");
});

test("アプリが強制終了されても、プロセスが残らない", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await app.editorOpen();
  await until("プレビューの起動", () => servers().length === 2);
  process.kill(app.pid, "SIGKILL");
  await until("終了", () => servers().length === 0, 10);
});

test("別のフォルダーに切り替え、次の起動でもそこを開く", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  const second = box.manuscripts("second", "次の本文");
  app = await launch(box);
  await until("最初の一覧", async () => (await app.text()).includes("firstの本"));
  await app.script(`localStorage.setItem("desktop-e2e", "残る")`);

  // 取り消すと、今のフォルダーのままです。
  run("wmctrl", "-i", "-a", windows()[0].id);
  keys("ctrl+o");
  await press("cancel", "原稿");
  assert.match(await app.text(), /firstの本/);

  keys("ctrl+o");
  await choosePath(second, "原稿");
  await until("次の一覧", async () => (await app.text()).includes("secondの本"));
  assert.doesNotMatch(await app.text(), /firstの本/);
  await app.close();
  await until("終了", () => servers().length === 0);

  app = await launch(box);
  await until("前回のフォルダー", async () => (await app.text()).includes("secondの本"));
  assert.equal(await app.script(`return localStorage.getItem("desktop-e2e")`), "残る");
});

test("前回のフォルダーがなければ、選び直せる", async () => {
  box.remember(join(box.home, "なくなった"));
  const folder = box.manuscripts("second", "次の本文");
  app = await launch(box);
  await press("ok", "Zenn");
  await choosePath(folder, "原稿");
  await until("一覧", async () => (await app.text()).includes("secondの本"));
});

test("ポートがふさがっていたら、別のプログラムの画面を出さない", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  const stranger = createServer((_, res) => res.end("別のプログラム"));
  await new Promise((done) => stranger.listen(PORT, "127.0.0.1", done));
  try {
    app = await launch(box);
    await dialog();
    assert.doesNotMatch(await app.url(), new RegExp(String(PORT)));
  } finally {
    stranger.closeAllConnections();
    await new Promise((done) => stranger.close(done));
  }
  await press("ok");
  await until("一覧", async () => (await app.text()).includes("firstの本"));
});

test("もう一度起動しても、ウィンドウは増えない", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await app.editorOpen();
  const second = spawn(binary, { env: { ...process.env, ...app.env }, stdio: "ignore" });
  const [code] = await new Promise((done) => second.once("exit", (...exit) => done(exit)));
  assert.equal(code, 0);
  assert.equal(windows().length, 1);
  assert.equal(run("pgrep", "-f", "runtime/app/dist/server/cli.mjs").trim().split("\n").length, 1);
});

test("許していない OS の機能と、iframe からの呼び出しを拒否する", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await app.editorOpen();
  const invoke = (command, payload) =>
    app.scriptAsync(
      `const done = arguments[2];
       __TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(() => done("ok"), (e) => done(String(e)));`,
      command,
      payload,
    );
  assert.match(await invoke("plugin:dialog|open", { options: {} }), /not allowed/);
  assert.match(
    await invoke("plugin:opener|open_url", { url: "https://example.com" }),
    /not allowed/,
  );

  // 埋め込みのページには呼び出しの関数がありません。生の口から送っても、鍵がないので届きません。
  // 届けば、PDF の一時ファイルができます。
  const exposed = await app.scriptAsync(`
    const done = arguments[0];
    const frame = document.createElement("iframe");
    frame.srcdoc = "<p>";
    frame.onload = () => {
      const target = frame.contentWindow;
      target.webkit?.messageHandlers?.ipc?.postMessage(JSON.stringify({
        cmd: "open_pdf", callback: 1, error: 2, payload: [37, 80, 68, 70, 45], options: {}, __TAURI_INVOKE_KEY__: "x",
      }));
      setTimeout(() => done(typeof target.__TAURI_INTERNALS__), 500);
    };
    document.body.append(frame);`);
  assert.equal(exposed, "undefined");
  assert.ok(!existsSync(join(box.home, "cache/io.github.utakatakyosui.zenn-book-studio/pdf")));
});

test("外部のリンクは、ウィンドウの外で開く", async () => {
  box.remember(box.manuscripts("first", "最初の本文"));
  app = await launch(box);
  await app.editorOpen();
  const before = await app.url();
  const opened = () =>
    existsSync(join(box.home, "opened"))
      ? readFileSync(join(box.home, "opened"), "utf8").trim().split("\n")
      : [];

  // 記事に埋め込んだページは、勝手にブラウザーで開きません。
  await app.script(`
    const frame = document.createElement("iframe");
    frame.src = "https://example.com/embed";
    document.body.append(frame);`);
  await sleep(1000);
  assert.deepEqual(opened(), []);

  for (const target of ["_blank", "_self"]) {
    await app.script(
      `document.querySelector("#outside")?.remove();
       const link = document.createElement("a");
       Object.assign(link, { id: "outside", href: "https://example.com/" + arguments[0], target: arguments[0], innerText: "外部" });
       link.style = "position:fixed;top:0;left:0;z-index:99999;width:400px;height:300px;background:#fff";
       document.body.append(link);`,
      target,
    );
    await sleep(200);
    // 利用者の操作がないと別のウィンドウは開けないので、本物のマウスで押します。
    run("xdotool", "mousemove", "--window", windows()[0].id, "150", "150", "click", "1");
    await until(target, () => opened().includes(`https://example.com/${target}`));
  }
  assert.equal(opened().length, 2);
  assert.equal(await app.url(), before);

  // 埋め込んだページなどが画面ごと外部へ移しても、編集画面に戻ります。
  await app.script(`setTimeout(() => (location.href = "https://example.com/top"))`);
  await until("移動先", () => opened().includes("https://example.com/top"));
  await until("編集画面", async () => (await app.text()).includes("firstの本"));
});

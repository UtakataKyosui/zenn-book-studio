// アプリに同梱するもの（Node.js、Studio と本番用の依存、日本語フォント）を src-tauri/runtime/ に集めます。
// ネイティブモジュールは OS ごとに違うので、アプリを作る OS の上で動かします。先に studio をビルドしてください。
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, globSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchTypstFonts } from "../../studio/scripts/typst-assets.ts";
import { nodeDistribution } from "./node-archive.mjs";

const desktop = fileURLToPath(new URL("..", import.meta.url));
const root = join(desktop, "../..");
const out = join(desktop, "src-tauri/runtime");
const windows = process.platform === "win32";

if (!existsSync(join(root, "apps/studio/dist/server/cli.mjs")))
  throw new Error("先に `pnpm moon run studio:build` を実行してください");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "fonts"), { recursive: true });

// `pnpm deploy` はルートの deploy スクリプトと名前が重なるので、`pm` で組み込みのほうを呼びます。
const { status } = spawnSync(
  "pnpm",
  [
    "--config.node-linker=hoisted",
    "--filter",
    "@utakatakyosui/zenn-book-studio",
    "pm",
    "deploy",
    "--prod",
    join(out, "app"),
  ],
  { cwd: root, stdio: "inherit", shell: windows },
);
if (status !== 0) throw new Error("Studio の依存を集められません");
// コマンドへのリンクは使いません。リンクが残ると、同梱のときに実体が重なります。
for (const bin of globSync("**/node_modules/.bin", { cwd: join(out, "app") }))
  rmSync(join(out, "app", bin), { recursive: true, force: true });

const node = await nodeDistribution(join(desktop, "node_modules/.cache/node"));
try {
  const name = windows ? "node.exe" : "node";
  copyFileSync(join(node.root, windows ? name : "bin/node"), join(out, name));
  copyFileSync(join(node.root, "LICENSE"), join(out, "NODE_LICENSE.txt"));
} finally {
  node.dispose();
}
for (const font of await fetchTypstFonts()) copyFileSync(font.path, join(out, "fonts", font.name));
console.log(`同梱物を集めました: ${out}`);

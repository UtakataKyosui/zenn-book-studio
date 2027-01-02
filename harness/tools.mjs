// 検査の道具を、版とチェックサムを固定して harness/.tools/ に入れ、リポジトリ直下で動かします。
//
//   node harness/tools.mjs install [名前...]   入れるだけ。名前を省くと全部
//   node harness/tools.mjs <名前> [引数...]    無ければ入れてから動かす
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
export const root = fileURLToPath(new URL("..", import.meta.url));
const toolsDir = join(here, ".tools");
const manifest = JSON.parse(readFileSync(join(here, "tools.json"), "utf8"));

/** 道具の実行ファイルの場所を返します。まだ無ければ取ってきて、チェックサムを確かめて入れます。 */
export async function ensure(name) {
  const entry = manifest[name];
  if (!entry) throw new Error(`知らない道具です: ${name}（${Object.keys(manifest).join("、")}）`);
  const platform = `${process.platform}-${process.arch}`;
  const asset = entry.assets[platform];
  if (!asset) throw new Error(`${name} ${entry.version} は ${platform} 向けの登録がありません`);
  const [file, sha256] = asset;

  const dir = join(toolsDir, `${name}-${entry.version}`);
  const bin = join(dir, entry.bin);
  if (!existsSync(bin)) await download(name, entry, file, sha256, dir);
  link(name, bin);
  return bin;
}

async function download(name, entry, file, sha256, dir) {
  const url = entry.url.replace("{version}", entry.version).replace("{asset}", file);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(body).digest("hex");
  if (actual !== sha256) throw new Error(`${file} のチェックサムが合いません: ${actual}`);

  // 途中で止まっても壊れた道具が残らないように、別の場所に作ってから名前を変えます。
  mkdirSync(toolsDir, { recursive: true });
  const temp = mkdtempSync(join(toolsDir, "tmp-"));
  try {
    const out = join(temp, "out");
    mkdirSync(out);
    if (file.endsWith(".tar.gz")) {
      const archive = join(temp, file);
      writeFileSync(archive, body);
      const { status } = spawnSync("tar", ["-xzf", archive, "-C", out], { stdio: "inherit" });
      if (status !== 0) throw new Error(`${file} を展開できません`);
    } else {
      writeFileSync(join(out, entry.bin), body);
    }
    chmodSync(join(out, entry.bin), 0o755);
    renameSync(out, dir);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  console.error(`${name} ${entry.version} を入れました`);
}

/** PATH に harness/.tools/bin を足せば、道具を名前だけで呼べるようにします。 */
function link(name, bin) {
  const binDir = join(toolsDir, "bin");
  mkdirSync(binDir, { recursive: true });
  rmSync(join(binDir, name), { force: true });
  symlinkSync(bin, join(binDir, name));
}

/** 道具をリポジトリ直下（か cwd）で動かし、終了コードを返します。 */
export async function run(name, args, { cwd = root } = {}) {
  const { status, error } = spawnSync(await ensure(name), args, { cwd, stdio: "inherit" });
  if (error) throw error;
  return status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) {
    console.error("使い方: node harness/tools.mjs install [名前...] | <名前> [引数...]");
    process.exit(2);
  }
  if (command === "install") {
    for (const name of args.length > 0 ? args : Object.keys(manifest)) await ensure(name);
  } else {
    process.exit(await run(command, args));
  }
}

// Node.js の公式の配布物を取ってきて、チェックサムを確かめて展開します。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** 中身のハッシュが登録と違えば、何も書かずに失敗します。 */
export function checked(bytes, sha256, name) {
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== sha256) throw new Error(`${name} のチェックサムが合いません: ${actual}`);
  return bytes;
}

/** 展開したディレクトリを返します。2 回目からは `cache` にあるものを使います。 */
export async function nodeDistribution(cache, platform = `${process.platform}-${process.arch}`) {
  const { version, assets } = JSON.parse(readFileSync(new URL("node.json", import.meta.url)));
  if (!assets[platform]) throw new Error(`${platform} 向けの Node.js の登録がありません`);
  const [suffix, sha256] = assets[platform];
  const name = `node-v${version}-${suffix}`;
  const archive = join(cache, name);
  const url = `https://nodejs.org/dist/v${version}/${name}`;

  mkdirSync(cache, { recursive: true });
  let bytes;
  try {
    bytes = checked(readFileSync(archive), sha256, name);
  } catch {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    bytes = checked(Buffer.from(await response.arrayBuffer()), sha256, name);
    writeFileSync(`${archive}.tmp`, bytes);
    renameSync(`${archive}.tmp`, archive);
  }

  const out = mkdtempSync(join(cache, "node-"));
  // Windows の標準の tar（bsdtar）は zip も展開できます。Git の tar が先に見つかると失敗するので、場所を指定します。
  const tar =
    process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
  const { status } = spawnSync(tar, ["-xf", archive, "-C", out], { stdio: "inherit" });
  if (status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`${name} を展開できません`);
  }
  return {
    root: join(out, name.replace(/\.(tar\.xz|zip)$/, "")),
    dispose: () => rmSync(dirname(join(out, name)), { recursive: true, force: true }),
  };
}

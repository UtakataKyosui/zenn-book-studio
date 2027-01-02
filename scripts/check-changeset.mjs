#!/usr/bin/env node
// 利用者に見える変更に changeset が付いているかを確認します。
//
//   node scripts/check-changeset.mjs [--base <ref>]   足りなければ exit 1（CI とローカル用）
//   node scripts/check-changeset.mjs --claude-stop    Claude Code の Stop hook 用（stdin に hook の JSON）
//
// 比較の基準は --base、なければ origin/main、それもなければ main です。基準が見つからないときは何もしません。
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const stopHook = args.includes("--claude-stop");
const baseArg = args.indexOf("--base") >= 0 ? args[args.indexOf("--base") + 1] : undefined;

// npm に公開される成果物の元になるファイル。packages/* と apps/studio の下は、次を除いて全て対象です（許可リストだと漏れるため、除外方式にしています）。
//   - テスト、E2E、フィクスチャ、開発用スクリプト
//   - Markdown、ライセンス、tsconfig、moon、Playwright の設定
const PACKAGE_DIR = /^(packages\/[^/]+|apps\/studio)\//;
const isNotReleased = (path) =>
  /(^|\/)(tests?|__tests__|e2e|fixtures|scripts|node_modules|dist|\.void)\//.test(path) ||
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) ||
  /\.md$/i.test(path) ||
  /(^|\/)(LICENSE|moon\.yml|tsconfig[^/]*\.json|playwright\.config\.[cm]?[jt]s)$/.test(path);
const isReleaseSource = (path) => PACKAGE_DIR.test(path) && !isNotReleased(path);
const isChangeset = (path) => /^\.changeset\/(?!README\.md$)[^/]+\.md$/.test(path);

function git(...gitArgs) {
  return execFileSync("git", gitArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function lines(text) {
  return text.split("\n").filter(Boolean);
}

function changedFiles(base) {
  const mergeBase = git("merge-base", base, "HEAD").trim();
  return new Set([
    ...lines(git("diff", "--name-only", `${mergeBase}...HEAD`)),
    ...lines(git("diff", "--name-only", "HEAD")),
    ...lines(git("ls-files", "--others", "--exclude-standard")),
  ]);
}

function findMissing() {
  let files;
  for (const base of baseArg ? [baseArg] : ["origin/main", "main"]) {
    try {
      files = changedFiles(base);
      break;
    } catch {
      // 次の候補を試します。
    }
  }
  if (!files) return undefined;
  const sources = [...files].filter(isReleaseSource); // 削除されたソースも利用者に見える変更です;
  const hasChangeset = [...files].some((path) => isChangeset(path) && existsSync(path));
  return sources.length > 0 && !hasChangeset ? sources : undefined;
}

const hint = [
  "利用者に見える変更なので、changeset を 1 つ追加してください。",
  "手順は .claude/skills/changeset/SKILL.md か docs/release.md を参照してください（`pnpm changeset` は対話式なので、.changeset/ にファイルを直接作る方が確実です）。",
  "テストや内部の整理だけでリリースが要らない場合は、PR に no-changeset ラベルを付けて、失敗したジョブを再実行してください。",
].join("\n");

if (stopHook) {
  let input = {};
  try {
    input = JSON.parse(await new Response(process.stdin).text());
  } catch {
    // JSON でなければ、何も言わずに終わります。
  }
  // 一度促したあとは止めません。Stop hook の無限ループを避けるためです。
  if (input.stop_hook_active) process.exit(0);
  let branch = "";
  try {
    branch = git("branch", "--show-current").trim();
  } catch {
    process.exit(0);
  }
  if (branch === "main" || branch === "changeset-release/main") process.exit(0);
  const missing = findMissing();
  if (missing) {
    const reason = `${hint}\n変更されたファイル: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " ほか" : ""}\nリリース不要と判断したなら、その理由を一言添えて、そのまま終わってかまいません。`;
    console.log(JSON.stringify({ decision: "block", reason }));
  }
  process.exit(0);
}

const missing = findMissing();
if (!missing) {
  console.log("changeset の確認: 問題ありません。");
  process.exit(0);
}
const message = `${hint}\n変更されたファイル:\n${missing.map((path) => `  - ${path}`).join("\n")}`;
console.error(
  process.env.GITHUB_ACTIONS
    ? `::error title=changeset がありません::${message.replaceAll("\n", "%0A")}`
    : message,
);
process.exit(1);

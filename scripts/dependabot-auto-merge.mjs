#!/usr/bin/env node
// 開いている Dependabot の PR を基準に照らして、満たすものだけをマージします。
//
//   GH_REPO=<owner>/<repo> DRY_RUN=true node scripts/dependabot-auto-merge.mjs   判定だけを表示する
//
// DRY_RUN がなければ、マージと rebase の依頼まで行います（Actions 用）。読み取りには GH_TOKEN、マージとコメントには MERGE_TOKEN を使います。PR のコードは取得も実行もしません。
// 基準の説明は docs/ci.md にあります。
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// CI が通っても人が見る更新です。void と vite-plus はデプロイとビルドの道具で、本番へのデプロイは CI で試せません。
// vite と vitest は vite-plus が同梱する版にそろえます。.github/dependabot.yml の toolchain グループと同じ並びです。
const MANUAL = [/^vite$/, /^vite-plus$/, /^vitest$/, /^void$/, /^@void\//];

// Dependabot の更新で変わってよいファイルです。それ以外が混ざった PR は人が見ます。
const ALLOWED_FILES =
  /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|(.+\/)?package\.json|\.github\/workflows\/([^/]+\.ya?ml|actions\.lock))$/;

function parseVersion(text) {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(text ?? "");
  return match && [match[1], match[2] ?? 0, match[3] ?? 0].map(Number);
}

// npm の ^ と同じ範囲の更新だけを、互換のある更新とみなします（0.x の minor と 0.0.x は互換とみなしません）。
export function isCompatible(from, to) {
  const [a, b] = [parseVersion(from), parseVersion(to)];
  if (!a || !b) return false;
  const pinned = a.findIndex((part) => part > 0); // ^ が固定する、左端の 0 でない桁
  if (pinned < 0 || a.slice(0, pinned + 1).some((part, index) => part !== b[index])) return false;
  const changed = a.findIndex((part, index) => part !== b[index]);
  return changed > pinned && b[changed] > a[changed];
}

// 破壊的変更の知らせとみなす書き方です。「non-breaking」などの打ち消しは除きます。
const BREAKING =
  /(?<!non-|no |without )\bbreaking[\s-]*changes?\b|^[^a-z\n]*breaking\b|\b\w+(\([^)\n]*\))?!:|\bdrop(s|ped)? support\b|\bno longer supports?\b|破壊的変更/im;

// 見出しのタグの中や、タグをまたいだ語も見つけるため、タグの位置で行に分けて探します。
export const mentionsBreaking = (text) => BREAKING.test(text.split(/<[^>]*>/).join("\n"));

// Dependabot の PR の本文とコミットメッセージで、1 つのパッケージについて書いた節です。
const sectionOf = (text, name) =>
  text
    .split(/^(?=Updates `|Bumps \[)/m)
    .find((part) => part.startsWith(`Updates \`${name}\``) || part.startsWith(`Bumps [${name}]`));

// PR の本文から 1 つのパッケージの節を読みます。complete は、変更履歴が省略なしで載っていることを表します。
export function notesInBody(body, name) {
  const section = sectionOf(body, name);
  if (!section) return { text: "", complete: false };
  const complete =
    /<summary>(Release notes|Changelog)<\/summary>/.test(section) &&
    !/\(truncated\)|_Description has been truncated_/.test(section);
  return { text: section, complete };
}

// リリースの一覧から、from より後で to までの本文をつなぎます。抜けがあり得るときは undefined を返します。
export function notesInReleases(releases, { name, from, to }, exhausted) {
  const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const [low, high] = [parseVersion(from), parseVersion(to)];
  const prefixes = [`${name}@`, `${name.split("/").pop()}@`];
  const own = releases.flatMap(({ tag_name: tag, body }) => {
    const prefix = prefixes.find((candidate) => tag.startsWith(candidate)) ?? "";
    const version = parseVersion(tag.slice(prefix.length));
    return version ? [{ version, body: body ?? "" }] : [];
  });
  const target = own.find(({ version }) => compare(version, high) === 0);
  const reachedStart = exhausted || own.some(({ version }) => compare(version, low) <= 0);
  if (!target?.body.trim() || !reachedStart) return undefined;
  return own
    .filter(({ version }) => compare(version, low) > 0 && compare(version, high) <= 0)
    .map(({ body }) => body)
    .join("\n");
}

// Dependabot のコミットメッセージから、更新するパッケージと前後の版を読みます。
export function parseUpdates(message) {
  // リリースノートの場所は、書き換えられる PR の本文ではなく、署名付きのコミットから読みます。
  const source = (name) =>
    /\[Release notes\]\(https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\)/.exec(
      sectionOf(message, name) ?? "",
    )?.[1];
  const versions = [
    ...message.matchAll(/^Updates `([^`]+)` from (\S+) to (\S+)$/gm),
    ...message.matchAll(/^Bumps \[([^\]]+)\]\(\S+\) from (\S+) to (\S+?)\.?$/gm),
  ].map(([, name, from, to]) => ({ name, from, to, source: source(name) }));
  const trailer = message.split(/^updated-dependencies:$/m)[1] ?? "";
  const names = [...trailer.matchAll(/^- dependency-name: "?([^"\n]+)"?$/gm)].map(
    ([, name]) => name,
  );
  return [...new Set(names)].flatMap((name) => {
    const found = versions.filter((version) => version.name === name);
    return found.length > 0 ? found : [{ name }];
  });
}

// PR の中身（作者、変更したファイル、版の上がり方）で止める理由を返します。
export function contentReasons({ commits, files }) {
  const reasons = [];
  // PR の作者だけでなくコミットも見ます。web-flow の署名は GitHub 自身が付けるため、名前だけを借りたコミットは通りません。
  const foreign = commits.filter(
    ({ author, committer, commit }) =>
      author?.login !== "dependabot[bot]" ||
      committer?.login !== "web-flow" ||
      !commit.verification?.verified,
  );
  if (commits.length === 0 || foreign.length > 0) reasons.push("Dependabot 以外のコミットがある");

  const paths = files.map((file) => file.filename);
  const unexpected = paths.filter((path) => !ALLOWED_FILES.test(path));
  if (paths.length === 0 || paths.length >= 100) reasons.push("変更されたファイルを確かめられない");
  if (unexpected.length > 0) reasons.push(`依存関係以外の変更がある: ${unexpected.join(", ")}`);

  const updates = commits.flatMap(({ commit }) => parseUpdates(commit.message));
  if (updates.length === 0) reasons.push("更新する版を読み取れない");
  for (const { name, from, to } of updates) {
    if (MANUAL.some((pattern) => pattern.test(name)))
      reasons.push(`手動で上げるパッケージ: ${name}`);
    else if (!from) reasons.push(`更新する版を読み取れない: ${name}`);
    else if (!isCompatible(from, to)) reasons.push(`互換とみなせない更新: ${name} ${from} → ${to}`);
  }
  return reasons;
}

export function checkReasons(runs) {
  const reasons = [];
  const ci = runs.filter((run) => run.name === "CI" && run.app.slug === "github-actions");
  if (ci.length === 0) reasons.push("CI が始まっていない");
  const pending = runs.filter((run) => run.status !== "completed");
  if (pending.length > 0)
    reasons.push(`終わっていないチェック: ${pending.map((run) => run.name).join(", ")}`);
  const failed = runs.filter(
    (run) =>
      run.status === "completed" &&
      !(run.name === "CI" ? ["success"] : ["success", "neutral", "skipped"]).includes(
        run.conclusion,
      ),
  );
  if (failed.length > 0)
    reasons.push(`成功していないチェック: ${failed.map((run) => run.name).join(", ")}`);
  return reasons;
}

const repo = process.env.GH_REPO;

function api(path, { token, method, from = repo, ...fields } = {}) {
  const args = ["api", `repos/${from}/${path}`];
  if (method) args.push("--method", method);
  for (const [key, value] of Object.entries(fields)) args.push("--raw-field", `${key}=${value}`);
  const env = token ? { ...process.env, GH_TOKEN: token } : process.env;
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8", env, maxBuffer: 2 ** 27 }));
}

// 版の上がり方が小さくても、破壊的変更の記載があるか、変更内容を確かめられない更新は止めます。
export function breakingReasons({ body, commits }) {
  const reasons = [];
  for (const update of commits.flatMap(({ commit }) => parseUpdates(commit.message))) {
    const { name, source } = update;
    // 型定義だけのパッケージにはリリースノートがありません。壊れれば CI の型検査で分かります。
    if (name.startsWith("@types/")) continue;
    let { text, complete } = notesInBody(body ?? "", name);
    // 更新が多い PR の本文は途中で切れるため、足りないときは GitHub Releases を読みます。
    if (!complete && !mentionsBreaking(text) && source) {
      try {
        const releases = [];
        for (let page = 1, more = true; page <= 5 && more && !complete; page++) {
          const found = api(`releases?per_page=100&page=${page}`, { from: source });
          releases.push(...found);
          more = found.length === 100;
          const notes = notesInReleases(releases, update, !more);
          if (notes !== undefined) [text, complete] = [`${text}\n${notes}`, true];
        }
      } catch {
        // 読めないときは、確かめられない更新として止めます。
      }
    }
    if (mentionsBreaking(text)) reasons.push(`破壊的変更の記載がある: ${name}`);
    else if (!complete) reasons.push(`リリースノートを確かめられない: ${name}`);
  }
  return reasons;
}

// マージした版がまだ公開されていない間は止めます。main への push で publish.yml が公開をやり直すためです。
function unreleasedVersion() {
  const file = api("contents/packages/mcp/package.json?ref=main");
  const { version } = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  const tags = api(`git/matching-refs/tags/v${version}`);
  return tags.some((tag) => tag.ref === `refs/tags/v${version}`) ? undefined : version;
}

function main() {
  const dryRun = process.env.DRY_RUN === "true";
  const token = process.env.MERGE_TOKEN;
  const lines = [];
  const report = (number, text) => {
    lines.push(`- #${number}: ${text}`);
    console.log(`#${number}: ${text}`);
  };
  const write = (path, options) => {
    if (!token) throw Error("AUTO_MERGE_TOKEN の secret が登録されていません。");
    return api(path, { ...options, token });
  };

  const pulls = api("pulls?state=open&base=main&sort=created&direction=asc&per_page=100").filter(
    (pull) =>
      pull.user.login === "dependabot[bot]" && pull.head.repo?.full_name === repo && !pull.draft,
  );
  const unreleased = pulls.length > 0 ? unreleasedVersion() : undefined;

  const judge = ({ number, head, body }) => {
    const commits = api(`pulls/${number}/commits?per_page=100`);
    const reasons = [
      ...contentReasons({ commits, files: api(`pulls/${number}/files?per_page=100`) }),
      ...checkReasons(api(`commits/${head.sha}/check-runs?filter=latest&per_page=100`).check_runs),
    ];
    // 判定したコミットと、マージするコミットをそろえます。
    if (commits.at(-1)?.sha !== head.sha) reasons.push("判定の途中でコミットが変わった");
    if (unreleased) reasons.push(`v${unreleased} の公開が終わっていない`);
    // ほかの理由で止まる PR のために、外のリポジトリまで読みに行きません。
    if (reasons.length === 0) reasons.push(...breakingReasons({ body, commits }));
    if (reasons.length > 0) return `手動で確認してください（${reasons.join("、")}）`;

    // main への push の CI はマージした PR のテストを省くため、今の main を含むコミットで CI が通ったものだけをマージします。
    if (api(`compare/main...${head.sha}`).behind_by > 0) {
      const since = Date.parse(commits.at(-1).commit.committer.date);
      const asked = api(`issues/${number}/comments?per_page=100`).some(
        (comment) =>
          comment.body.trim() === "@dependabot rebase" && Date.parse(comment.created_at) > since,
      );
      if (!asked && !dryRun)
        write(`issues/${number}/comments`, { method: "POST", body: "@dependabot rebase" });
      return "基準を満たしています。main が進んだため、rebase と CI のあとにマージします";
    }

    if (dryRun) return "基準を満たしています";
    write(`pulls/${number}/merge`, { method: "PUT", merge_method: "merge", sha: head.sha });
    return "マージしました";
  };

  for (const pull of pulls) {
    try {
      report(pull.number, judge(pull));
    } catch (error) {
      // 1 件の失敗で残りを止めません。最後に workflow を失敗させて知らせます。
      report(pull.number, `処理に失敗しました（${error.stderr?.trim() || error.message}）`);
      process.exitCode = 1;
    }
  }

  if (pulls.length === 0) lines.push("開いている Dependabot の PR はありません。");
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Dependabot の PR\n\n${lines.join("\n")}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

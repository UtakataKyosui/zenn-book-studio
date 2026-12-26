import assert from "node:assert/strict";
import { test } from "node:test";
import {
  breakingReasons,
  checkReasons,
  contentReasons,
  isCompatible,
  mentionsBreaking,
  notesInReleases,
  parseUpdates,
} from "./dependabot-auto-merge.mjs";

const message = (updates) =>
  [
    "chore(deps): bump the group",
    "",
    ...updates.map(([name, from, to]) => `Updates \`${name}\` from ${from} to ${to}`),
    "",
    "---",
    "updated-dependencies:",
    ...updates.map(([name, , to]) => `- dependency-name: "${name}"\n  dependency-version: ${to}`),
    "...",
  ].join("\n");

const commit = (updates, overrides = {}) => ({
  author: { login: "dependabot[bot]" },
  committer: { login: "web-flow" },
  commit: { message: message(updates), verification: { verified: true } },
  ...overrides,
});
const files = [{ filename: "pnpm-lock.yaml" }, { filename: "apps/studio/package.json" }];
const run = (name, conclusion, status = "completed") => ({
  name,
  status,
  conclusion,
  app: { slug: "github-actions" },
});

test("^ の範囲の更新だけを互換とみなす", () => {
  for (const [from, to] of [
    ["1.87.0", "1.94.0"],
    ["19.3.3", "19.3.4"],
    ["0.5.18", "0.5.20"],
    ["v5.0.0", "v5.0.1"],
  ])
    assert.equal(isCompatible(from, to), true, `${from} → ${to}`);
  for (const [from, to] of [
    ["3.8.1", "4.3.2"],
    ["0.35.0", "0.37.1"],
    ["0.0.7", "0.0.8"],
    ["1.2.0", "1.1.9"],
    ["1.2.0", "1.2.0"],
    ["1.2.0", "1.3.0-beta.1"],
    ["1.2.0", undefined],
  ])
    assert.equal(isCompatible(from, to), false, `${from} → ${to}`);
});

test("1 件だけの PR のメッセージも読む", () => {
  const text =
    'Bumps [@huggingface/transformers](https://github.com/huggingface/transformers.js) from 3.8.1 to 4.3.2.\n\n---\nupdated-dependencies:\n- dependency-name: "@huggingface/transformers"\n  dependency-version: 4.3.2\n...';
  assert.deepEqual(parseUpdates(text), [
    { name: "@huggingface/transformers", from: "3.8.1", to: "4.3.2", source: undefined },
  ]);
});

test("Dependabot だけが作った互換のある更新を通す", () => {
  const commits = [commit([["effect", "4.2.0", "4.2.1"]])];
  assert.deepEqual(contentReasons({ commits, files }), []);
});

test("1 件でも基準から外れたら止める", () => {
  const updates = [
    ["effect", "4.2.0", "4.2.1"],
    ["agents", "0.35.0", "0.37.1"],
    ["void", "1.13.1", "1.13.2"],
  ];
  assert.deepEqual(contentReasons({ commits: [commit(updates)], files }), [
    "互換とみなせない更新: agents 0.35.0 → 0.37.1",
    "手動で上げるパッケージ: void",
  ]);
});

test("Dependabot を名乗るだけのコミットを止める", () => {
  const updates = [["effect", "4.2.0", "4.2.1"]];
  for (const overrides of [
    { author: { login: "someone" } },
    { committer: { login: "dependabot[bot]" } },
    { commit: { message: message(updates), verification: { verified: false } } },
  ])
    assert.ok(contentReasons({ commits: [commit(updates, overrides)], files }).length > 0);
});

test("依存関係以外のファイルや、読めないメッセージを止める", () => {
  const commits = [commit([["effect", "4.2.0", "4.2.1"]])];
  const extra = [...files, { filename: "apps/studio/src/index.ts" }];
  assert.equal(contentReasons({ commits, files: extra }).length, 1);
  assert.equal(contentReasons({ commits: [commit([])], files }).length, 1);
});

test("CI の成功を必須にし、ほかのチェックの失敗と未完了でも止める", () => {
  assert.deepEqual(checkReasons([run("CI", "success"), run("deploy", "skipped")]), []);
  assert.equal(checkReasons([]).length, 1);
  assert.equal(checkReasons([run("CI", "skipped")]).length, 1);
  assert.equal(checkReasons([run("CI", "success"), run("CodeQL", "failure")]).length, 1);
  assert.equal(checkReasons([run("CI", "success"), run("CodeQL", null, "in_progress")]).length, 1);
});

test("破壊的変更の知らせを見分ける", () => {
  for (const text of [
    "<h3>⚠ BREAKING CHANGES</h3>",
    "### Breaking",
    "<li>This is a <strong>breaking</strong> change</li>",
    '<a href="https://example.com">feat!: rename the option</a>',
    "- feat(core)!: rename the option",
    "Dropped support for Node.js 20",
    "This version no longer supports Node.js 20",
  ])
    assert.equal(mentionsBreaking(text), true, text);
  for (const text of [
    "Bump the non-breaking-changes group",
    "There are no breaking changes in this release",
    "Fix line breaking in Safari",
  ])
    assert.equal(mentionsBreaking(text), false, text);
});

test("本文に全部載っている更新は、記載の有無で決める", () => {
  const commits = [commit([["effect", "4.2.0", "4.2.1"]])];
  const body = (notes) =>
    `Updates \`effect\` from 4.2.0 to 4.2.1\n<details>\n<summary>Release notes</summary>\n${notes}\n</details>`;
  assert.deepEqual(breakingReasons({ body: body("Fix a bug"), commits }), []);
  assert.deepEqual(breakingReasons({ body: body("<h3>Breaking Changes</h3>"), commits }), [
    "破壊的変更の記載がある: effect",
  ]);
  assert.deepEqual(breakingReasons({ body: "", commits }), [
    "リリースノートを確かめられない: effect",
  ]);
  assert.deepEqual(
    breakingReasons({ body: "", commits: [commit([["@types/node", "26.6.11", "26.6.12"]])] }),
    [],
  );
});

test("Releases からは、更新する範囲の本文だけを、抜けなく読めたときに使う", () => {
  const update = { name: "@mastra/core", from: "1.87.0", to: "1.89.0" };
  const release = (tag_name, body = tag_name) => ({ tag_name, body });
  const releases = [
    release("@mastra/core@1.90.0"),
    release("@mastra/memory@1.89.0", "other"),
    release("@mastra/core@1.89.0"),
    release("@mastra/core@1.88.0"),
  ];
  const notes = "@mastra/core@1.89.0\n@mastra/core@1.88.0";
  assert.equal(notesInReleases(releases, update, false), undefined);
  assert.equal(notesInReleases(releases, update, true), notes);
  assert.equal(
    notesInReleases([...releases, release("@mastra/core@1.87.0")], update, false),
    notes,
  );
  assert.equal(notesInReleases(releases, { ...update, to: "1.91.0" }, true), undefined);
});

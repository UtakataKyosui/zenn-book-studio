import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkReasons,
  contentReasons,
  isCompatible,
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
    { name: "@huggingface/transformers", from: "3.8.1", to: "4.3.2" },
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

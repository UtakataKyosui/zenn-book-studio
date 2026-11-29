import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { memoRead } from "../src/shared/memo-read.ts";

test("同じ原稿は1回だけ読み込み、結果を共有する", async () => {
  const calls: string[] = [];
  const read = memoRead(async (id) => {
    calls.push(id);
    return `source:${id}`;
  });
  const results = await Promise.all([read("a"), read("a"), read("b")]);
  assert.deepEqual(results, ["source:a", "source:a", "source:b"]);
  assert.deepEqual(calls, ["a", "b"]);
});

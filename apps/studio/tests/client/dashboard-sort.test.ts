import { expect, test } from "vite-plus/test";
import { sortEntries } from "../../src/client/lib/dashboard-sort.ts";

const entries = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
const dates: Record<string, string> = {
  a: "2025-01-01 09:00",
  c: "2025-03-01T00:00:00.000Z",
  d: "broken",
};

test("追加順は元の並びのまま", () => {
  expect(sortEntries(entries, "added", (id) => dates[id]).map((e) => e.id)).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});

test("公開順は新しい順で、日付のないものは元の順で最後に置く", () => {
  expect(sortEntries(entries, "published", (id) => dates[id]).map((e) => e.id)).toEqual([
    "c",
    "a",
    "b",
    "d",
  ]);
});

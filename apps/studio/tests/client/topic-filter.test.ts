import { expect, test } from "vite-plus/test";
import {
  collectTopics,
  matchesTopics,
  summarizeTopics,
} from "../../src/client/lib/topic-filter.ts";

test("候補の topics は重複を除いて名前順に並べる", () => {
  expect(collectTopics([["vite", "react"], ["react", "zenn"], []])).toEqual([
    "react",
    "vite",
    "zenn",
  ]);
  expect(collectTopics([])).toEqual([]);
});

test("topics を選んでいないときはどの原稿も一致する", () => {
  expect(matchesTopics(["react"], [])).toBe(true);
  expect(matchesTopics([], [])).toBe(true);
  expect(matchesTopics(undefined, [])).toBe(true);
});

test("選んだ topics をすべて含む原稿だけが一致する", () => {
  expect(matchesTopics(["react", "vite", "zenn"], ["react", "vite"])).toBe(true);
  expect(matchesTopics(["react"], ["react", "vite"])).toBe(false);
  expect(matchesTopics([], ["react"])).toBe(false);
  expect(matchesTopics(undefined, ["react"])).toBe(false);
});

test("topics が上限以内ならすべて表示し、あふれた分はまとめない", () => {
  expect(summarizeTopics(["a", "b"], 3)).toEqual({ shown: ["a", "b"], hidden: [] });
  expect(summarizeTopics(["a", "b", "c"], 3)).toEqual({ shown: ["a", "b", "c"], hidden: [] });
});

test("topics が上限を超えたら先頭だけ表示し、残りを hidden に入れる", () => {
  expect(summarizeTopics(["a", "b", "c", "d", "e"], 3)).toEqual({
    shown: ["a", "b", "c"],
    hidden: ["d", "e"],
  });
});

test("topics がない原稿では何も表示しない", () => {
  expect(summarizeTopics(undefined, 3)).toEqual({ shown: [], hidden: [] });
  expect(summarizeTopics([], 3)).toEqual({ shown: [], hidden: [] });
});

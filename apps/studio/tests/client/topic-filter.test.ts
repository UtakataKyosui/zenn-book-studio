import { expect, test } from "vite-plus/test";
import { summarizeTopics } from "../../src/client/lib/topic-filter.ts";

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

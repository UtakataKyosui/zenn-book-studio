import { test, expect } from "vite-plus/test";
import { passages, similarity } from "../../src/client/lib/semantic-search.ts";

test("long Japanese manuscripts are searched through overlapping passages including their ending", () => {
  const source = "あ".repeat(700) + "末尾の重要な話題";
  const result = passages("記事タイトル", [source, "別の章"]);
  expect(result[0]).toBe("記事タイトル");
  expect(result[1]).toBe("記事タイトル\n" + "あ".repeat(400));
  expect(result.join("\n")).toContain("末尾の重要な話題");
  expect(result.at(-1)).toBe("記事タイトル\n別の章");
  expect(result.every((text) => text.length <= 481)).toBe(true);
});

test("normalized embeddings rank related meaning above orthogonal vectors", () => {
  const query = [1, 0];
  expect(similarity(query, [0.8, 0.6])).toBeGreaterThan(similarity(query, [0, 1]));
  expect(similarity(query, query)).toBe(1);
});

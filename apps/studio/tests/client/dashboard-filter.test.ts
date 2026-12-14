import { expect, test } from "vite-plus/test";
import { countActiveFilters } from "../../src/client/lib/dashboard-filter.ts";

const none = { publication: "all", articleType: "", workScope: "all", topics: [] };

test("何も絞り込んでいないときの条件数は 0", () => {
  expect(countActiveFilters("記事", none)).toBe(0);
  expect(countActiveFilters("本", none)).toBe(0);
});

test("公開状態と記事の種類は設定していれば 1 件ずつ数える", () => {
  expect(countActiveFilters("記事", { ...none, publication: "published" })).toBe(1);
  expect(countActiveFilters("記事", { ...none, articleType: "tech" })).toBe(1);
  expect(countActiveFilters("記事", { ...none, publication: "draft", articleType: "idea" })).toBe(
    2,
  );
});

test("topics は選んだ数だけ数える", () => {
  expect(countActiveFilters("記事", { ...none, topics: ["react", "vite"] })).toBe(2);
  expect(
    countActiveFilters("記事", {
      publication: "unknown",
      articleType: "tech",
      workScope: "all",
      topics: ["react"],
    }),
  ).toBe(3);
});

test("本の一覧では記事の種類を数えない", () => {
  expect(countActiveFilters("本", { ...none, articleType: "tech" })).toBe(0);
  expect(countActiveFilters("本", { ...none, articleType: "tech", topics: ["react"] })).toBe(1);
});

test("work の絞り込みは記事のときだけ数える", () => {
  expect(countActiveFilters("記事", { ...none, workScope: "work" })).toBe(1);
  expect(countActiveFilters("本", { ...none, workScope: "work" })).toBe(0);
});

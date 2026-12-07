import { expect, test } from "vite-plus/test";
import { fixManuscript } from "../../src/client/lib/manuscript-linter.ts";
import { findTerms } from "../../src/client/lib/wrap-terms.ts";
import { parseTerms } from "../../src/client/lib/writing-settings.ts";

const both = { markdownlint: true, textlint: true };
const none = { markdownlint: false, textlint: false };

test("語を長いものから探し、単語の途中には一致させない", () => {
  expect(findTerms("Agentic Coding と Agentic Codings", ["Agentic Coding"])).toEqual([
    { start: 0, term: "Agentic Coding" },
  ]);
  expect(findTerms("AI Agent と AI", ["AI", "AI Agent"])).toEqual([
    { start: 0, term: "AI Agent" },
    { start: 11, term: "AI" },
  ]);
  expect(findTerms("MAIN", ["AI"])).toEqual([]);
  expect(findTerms("AIは便利", ["AI"])).toEqual([{ start: 0, term: "AI" }]);
});

test("設定の語は 1 行 1 語に整え、空行・重複・バッククォートを除く", () => {
  expect(parseTerms(" Agentic Coding \n\nAI\nAI\n`bad`\r\nMCP")).toEqual([
    "Agentic Coding",
    "AI",
    "MCP",
  ]);
});

test("登録した語を本文だけ囲み、コードや囲み済みの語は変えない", async () => {
  const source = [
    "---",
    "title: Agentic Coding",
    "---",
    "",
    "Agentic Codingを始める。`Agentic Coding`は囲み済み。",
    "",
    "```text",
    "Agentic Coding",
    "```",
    "",
  ].join("\n");
  const result = await fixManuscript(source, none, { terms: ["Agentic Coding"], autofix: false });
  expect(result.source).toBe(
    source.replace("\nAgentic Codingを始める", "\n`Agentic Coding`を始める"),
  );
  expect(result.wrapped).toBe(1);
  expect(result.fixed).toBe(0);
});

test("語を登録していなければ原稿を変えない", async () => {
  const source = "# 題\n\nAgentic Codingを始める。\n";
  const result = await fixManuscript(source, none, { terms: [], autofix: false });
  expect(result).toMatchObject({ source, wrapped: 0, fixed: 0 });
});

test("自動修正を有効にすると、Lint が直せる指摘を直す", async () => {
  const source = "# 検査\n\nGithubを使います。\n\n* 項目\n";
  const result = await fixManuscript(source, both, { terms: [], autofix: true });
  expect(result.source).toContain("GitHubを使います。");
  expect(result.source).toContain("- 項目");
  expect(result.fixed).toBeGreaterThanOrEqual(2);
  expect(result.issues.map((issue) => issue.rule)).not.toContain("MD004");
});

test("自動修正を無効にすると Lint の指摘は直さない", async () => {
  const source = "# 検査\n\nGithubを使います。\n\n* 項目\n";
  const result = await fixManuscript(source, both, { terms: [], autofix: false });
  expect(result.source).toBe(source);
  expect(result.issues.length).toBeGreaterThan(0);
});

test("コードブロックと囲み済みのコードは自動修正しない", async () => {
  const source = "# 検証\n\n```text\nGithubは効く\n```\n\n`Githubは効く`\n";
  const result = await fixManuscript(source, both, { terms: [], autofix: true });
  expect(result.source).toBe(source);
});

test("語の囲みと自動修正を同時に行える", async () => {
  const source = "# 検査\n\nGithubでAgentic Codingを使います。\n";
  const result = await fixManuscript(source, both, { terms: ["Agentic Coding"], autofix: true });
  // The repository's ja-spacing rules want a space around inline code, so they add it.
  expect(result.source).toContain("GitHubで `Agentic Coding` を使います。");
});

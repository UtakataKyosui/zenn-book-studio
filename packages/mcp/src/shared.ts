import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { Library } from "@utakatakyosui/zenn-book-core";
import {
  checkSuggestion,
  notationProblem,
  splitManuscript,
  type SuggestionFailure,
} from "@utakatakyosui/zenn-manuscript";
import { parse } from "yaml";
import { z } from "zod";

/** Characters accepted for a manuscript or a suggestion; Zenn rejects far longer articles. */
export const maxText = 400_000;
export const maxStyleGuideBytes = 1024 * 1024;
export const styleGuidePath = ".zenn-studio/style.md";
export const guideUri = "zenn-studio://guides/zenn-markdown";
export const styleGuideUri = "zenn-studio://style-guide";
export const manuscriptUri = (id: string) => "zenn-studio://manuscripts/" + id;

export const json = (value: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  structuredContent: value,
});

export const toolError = (error: unknown): CallToolResult => ({
  content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
  isError: true,
});

/** Lets a client tell whether the file changed between reading and proposing. */
export const revisionOf = (source: string) =>
  createHash("sha256").update(source).digest("hex").slice(0, 16);

export function kindOf(id: string) {
  if (id.startsWith("articles/")) return "article";
  if (id.endsWith("/config.yaml")) return "book-config";
  if (id.endsWith("/print.yaml")) return "print-config";
  return "chapter";
}

export function titleOf(library: Library, id: string) {
  try {
    const source = library.read(id);
    const yaml = id.endsWith(".yaml")
      ? source
      : splitManuscript(source).metadata.replace(/^(?:\uFEFF)?---\r?\n|---\s*$/g, "");
    const title = (parse(yaml) as { title?: unknown } | null)?.title;
    return typeof title === "string" ? title : undefined;
  } catch {
    // A file with broken YAML is still listed; reading it shows the problem.
    return undefined;
  }
}

/** Reads the author's style guide under the manuscript root without following links. */
export function readStyleGuide(root: string) {
  const [directory, file] = styleGuidePath.split("/");
  const parent = lstatSync(join(root, directory), { throwIfNoEntry: false });
  if (parent?.isSymbolicLink()) throw Error("スタイルガイドにリンクは使えません");
  if (!parent?.isDirectory()) return null;
  const stat = lstatSync(join(root, directory, file), { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw Error("スタイルガイドにリンクは使えません");
  if (!stat?.isFile()) return null;
  if (stat.size > maxStyleGuideBytes)
    throw Error("スタイルガイドが大きすぎます。1 MB 以下にしてください");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      readFileSync(join(root, directory, file)),
    );
  } catch {
    throw Error("スタイルガイドを UTF-8 で保存してください");
  }
}

const failureMessages: Record<SuggestionFailure, string> = {
  "yaml-header":
    "提案に YAML ヘッダー（--- で囲まれた前付け）が含まれています。本文だけを返してください。前付けは元の原稿のものが保持されます。",
  "zenn-notation":
    "提案が原稿の Zenn 記法（:::message、```js:ファイル名、@[card]、埋め込み URL、HTML、数式など）を一字一句・同じ順序で保持していません。protect_zenn_notation の目印を残したまま書き直してください。",
};

export function suggestionResult(
  original: string,
  suggestion: string,
  task: "rewrite" | "continue",
  blocks?: { id: string; raw: string }[],
) {
  const checked = checkSuggestion(original, suggestion, {
    preserveNotation: task === "rewrite",
    blocks,
  });
  if ("text" in checked) return { ok: true as const, text: checked.text };
  return {
    ok: false as const,
    failure: checked.failure,
    message: failureMessages[checked.failure],
    ...(checked.failure === "zenn-notation" && blocks?.length
      ? { markers: notationProblem(blocks, suggestion) }
      : {}),
  };
}

export const ProtectedBlocks = z
  .array(z.object({ id: z.string().max(200), raw: z.string().max(maxText) }))
  .max(2_000);
export const Task = z
  .enum(["rewrite", "continue"])
  .describe(
    "rewrite は本文全体の推敲（Zenn 記法をすべて同じ順序で保持する必要がある）、continue は本文の末尾に続ける文章",
  );
export const ManuscriptId = z
  .string()
  .max(300)
  .describe("list_manuscripts が返す原稿の ID（例: articles/foo.md、books/my-book/intro.md）");

import { createHash } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/server";
import {
  checkSuggestion,
  notationProblem,
  splitManuscript,
  type SuggestionFailure,
} from "@utakatakyosui/zenn-manuscript";
import { parse } from "yaml";
import { z } from "zod";
import type { ManuscriptSource } from "./source.ts";

/** Characters accepted for a manuscript or a suggestion; Zenn rejects far longer articles. */
export const maxText = 400_000;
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

export async function titleOf(source: ManuscriptSource, id: string) {
  try {
    const text = await source.read(id);
    const yaml = id.endsWith(".yaml")
      ? text
      : splitManuscript(text).metadata.replace(/^(?:\uFEFF)?---\r?\n|---\s*$/g, "");
    const title = (parse(yaml) as { title?: unknown } | null)?.title;
    return typeof title === "string" ? title : undefined;
  } catch {
    // A file with broken YAML is still listed; reading it shows the problem.
    return undefined;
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

/**
 * What `propose_manuscript_update` returns for the file `source`: the whole file as it would be
 * saved (the YAML header and line endings are kept), or why the suggestion was refused.
 * Nothing is written. The caller rejects `.yaml` files before calling this.
 * `revision` is the current file's, so a client that was told the file is stale can read again.
 */
export function proposeManuscriptUpdate(
  source: string,
  {
    suggestion,
    task,
    blocks,
    revision,
  }: {
    suggestion: string;
    task: "rewrite" | "continue";
    blocks?: { id: string; raw: string }[];
    revision?: string;
  },
) {
  const current = revisionOf(source);
  if (revision && revision !== current)
    return {
      ok: false as const,
      failure: "stale" as const,
      message: "原稿が読んだ後に更新されています。read_manuscript で読み直してください",
      revision: current,
    };
  const { metadata, body } = splitManuscript(source);
  const result = suggestionResult(body, suggestion, task, blocks);
  if (!result.ok) return { ...result, revision: current };
  let end = result.text.length;
  if (task === "rewrite") {
    while (end > 0 && result.text[end - 1] === "\n") end--;
  }
  const joined =
    task === "rewrite"
      ? result.text.slice(0, end) + "\n"
      : body.trimEnd() + "\n\n" + result.text.trim() + "\n";
  // Keep the file's line endings; models answer with LF.
  const lf = joined.replaceAll("\r\n", "\n");
  const nextBody = source.includes("\r\n") ? lf.replaceAll("\n", "\r\n") : lf;
  // Zenn front matter is followed by a blank line; keep one if the model dropped it.
  const proposedSource =
    metadata +
    (metadata && !/^\r?\n/.test(nextBody) ? (source.includes("\r\n") ? "\r\n" : "\n") : "") +
    nextBody;
  return {
    ok: true as const,
    revision: current,
    changed: proposedSource !== source,
    proposedSource,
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

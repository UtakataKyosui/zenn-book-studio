import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

/** Front matter key that records the branch an article was created on. */
export const articleBranchKey = "studio_branch";

const frontMatter = /^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function header(source: string) {
  const yaml = frontMatter.exec(source)?.[1];
  if (yaml === undefined) return null;
  const document = parseDocument(yaml);
  if (document.errors.length) return null;
  const value = document.toJS() as Record<string, unknown> | null;
  return value && typeof value === "object" ? value : null;
}

/** The branch recorded in an article's front matter, or null when none is recorded. */
export function articleBranch(source: string) {
  const branch = header(source)?.[articleBranchKey];
  return typeof branch === "string" && branch.trim() ? branch.trim() : null;
}

/**
 * The branch a draft article may only be saved on. Published articles and articles without a
 * recorded branch are not tied to a branch.
 */
export function draftBranch(source: string) {
  const value = header(source);
  if (!value || value.published === true) return null;
  return articleBranch(source);
}

/** Why `source` cannot be saved while `current` is open, or null when it can. */
export function articleBranchMismatch(id: string, source: string, current?: string | null) {
  if (!/^articles\/[^/]+\.md$/.test(id)) return null;
  const branch = draftBranch(source);
  if (!branch || branch === current) return null;
  return `この記事は ${branch} ブランチで作成された執筆中の記事です。ワークスペース設定で ${branch} を開いてから保存してください`;
}

/**
 * Why an article cannot be saved because its saved or new text ties it to a branch other than
 * `current`. Callers must also reject an `original` that differs from the stored file.
 */
export function articleSaveMismatch(
  id: string,
  source: string,
  original: string | null,
  current?: string | null,
) {
  return (
    (original !== null && articleBranchMismatch(id, original, current)) ||
    articleBranchMismatch(id, source, current)
  );
}

/** Adds the branch to a new article's front matter. */
export function withArticleBranch(template: string, branch: string | null) {
  if (!branch) return template;
  return template.replace(
    /\r?\n---\r?\n/,
    (end) => `\n${articleBranchKey}: ${JSON.stringify(branch)}${end}`,
  );
}

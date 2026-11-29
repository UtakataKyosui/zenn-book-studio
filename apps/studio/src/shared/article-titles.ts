import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

/** Titles from article frontmatter, keyed by manuscript path. */
export async function articleTitles(
  files: string[],
  read: (id: string) => string | Promise<string>,
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    files
      .filter((id) => /^articles\/[^/]+\.md$/.test(id))
      .map(async (id) => {
        try {
          const source = await read(id);
          const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1];
          if (!header) return null;
          const document = parseDocument(header);
          if (document.errors.length) return null;
          const title = (document.toJS() as { title?: unknown } | null)?.title;
          return typeof title === "string" && title.trim() ? [id, title.trim()] : null;
        } catch {
          return null;
        }
      }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}

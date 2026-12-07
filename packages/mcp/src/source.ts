import type { LinkedPage } from "@utakatakyosui/zenn-manuscript/links";

/**
 * Where the MCP server reads manuscripts from.
 *
 * Reads are asynchronous so the same tools run over the local disk and over a remote
 * repository (the Worker reads a GitHub snapshot). The server only reads; writing
 * back is left to the client, or to tools the caller registers on the returned server.
 * This file and the modules the Worker imports must not use `node:fs` or `node:path`.
 */
export interface ManuscriptSource {
  /** IDs such as `articles/foo.md` and `books/my-book/config.yaml`, in display order. */
  list(): Promise<string[]>;
  /**
   * The file's whole text. A manuscript that does not exist rejects with an Error whose
   * `code` is `"ENOENT"`, which `pre_save_check` reads as a new file. Any other rejection
   * (a bad path, a link) is reported to the client as an error.
   */
  read(id: string): Promise<string>;
  /** The author's `.zenn-studio/style.md`, or null when there is none. Rejects when it cannot be used. */
  styleGuide(): Promise<string | null>;
}

/** Fetches the public pages linked from a body; see `fetch_linked_pages`. */
export type FetchLinks = (markdown: string, signal: AbortSignal) => Promise<LinkedPage[]>;

/** Whether `read` rejected because the manuscript does not exist. */
export const isNotFound = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === "ENOENT";

/** Titles are read one file at a time; this bounds how many reads a listing has in flight. */
export const listingConcurrency = 8;

/** A listing reads the title of at most this many manuscripts; the rest are left out, not read. */
export const listingLimit = 100;

/** Maps `items` with at most `limit` calls of `fn` running at once, keeping the order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

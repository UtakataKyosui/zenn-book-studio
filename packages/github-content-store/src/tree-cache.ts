import type { TreeEntry } from "./types.ts";

/** A commit's root tree SHA and its recursive listing. Frozen, so callers cannot change it. */
export interface CachedTree {
  tree: string;
  entries: readonly Readonly<TreeEntry>[];
}

/**
 * Recursive trees this JavaScript isolate (a Cloudflare Worker, for example) has already listed, by commit SHA.
 *
 * A commit's SHA is the hash of its content, root tree included, and a tree's SHA is the hash of
 * its entries, so the listing for a commit SHA never changes: an unchanged branch costs only the
 * ref lookup, and a new commit gets a new SHA and is listed afresh. A lookup only happens after
 * the requester's own token returned that commit SHA from their ref, so they can already read the
 * tree, and sharing the cache between sessions reveals nothing.
 *
 * The cache lives as long as the isolate. It holds at most {@link maxCachedTrees} trees and, as a
 * rough size bound, {@link maxCachedEntries} tree entries in all; the trees used least recently
 * are dropped first. Concurrent requests for one SHA share a single load, and failed loads (a
 * truncated tree included) are not cached.
 */
const maxCachedTrees = 32;
const maxCachedEntries = 64 * 1024;

const stored = new Map<string, CachedTree>();
const pending = new Map<string, Promise<CachedTree>>();
let storedEntries = 0;

function freeze(tree: string, entries: readonly TreeEntry[]): CachedTree {
  return Object.freeze({
    tree,
    entries: Object.freeze(entries.map((entry) => Object.freeze({ ...entry }))),
  });
}

function remember(commit: string, value: CachedTree) {
  if (value.entries.length > maxCachedEntries / 4) return;
  const previous = stored.get(commit);
  if (previous) storedEntries -= previous.entries.length;
  stored.delete(commit);
  stored.set(commit, value);
  storedEntries += value.entries.length;
  for (const [oldest, old] of stored) {
    if (stored.size <= maxCachedTrees && storedEntries <= maxCachedEntries) break;
    stored.delete(oldest);
    storedEntries -= old.entries.length;
  }
}

/** The commit's tree: from the cache, or from `load` once, then cached. */
export async function cachedTree(
  commit: string,
  load: () => Promise<{ tree: string; entries: readonly TreeEntry[] }>,
): Promise<CachedTree> {
  const hit = stored.get(commit);
  if (hit) {
    // Most recently used goes last, so it is dropped last.
    stored.delete(commit);
    stored.set(commit, hit);
    return hit;
  }
  let loading = pending.get(commit);
  if (!loading) {
    loading = load().then(
      ({ tree, entries }) => {
        pending.delete(commit);
        const value = freeze(tree, entries);
        remember(commit, value);
        return value;
      },
      (error: unknown) => {
        pending.delete(commit);
        throw error;
      },
    );
    pending.set(commit, loading);
  }
  return loading;
}

/** Empties the cache. Tests whose fake GitHub reuses commit SHAs for other trees call it between cases. */
export function clearTreeCache() {
  stored.clear();
  pending.clear();
  storedEntries = 0;
}

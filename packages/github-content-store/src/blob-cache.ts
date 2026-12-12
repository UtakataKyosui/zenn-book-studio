/**
 * Git blobs this JavaScript isolate (a Cloudflare Worker, for example) has already downloaded, by blob SHA.
 *
 * A blob's SHA is the hash of its bytes, so a cached copy is always the current content of any
 * tree entry with that SHA: an unchanged manuscript is never downloaded again, and a changed one
 * gets a new SHA and is fetched. A lookup only happens for an entry of the requester's own tree,
 * which they can already read, so sharing the cache between sessions reveals nothing.
 *
 * The cache lives as long as the isolate and holds at most {@link maxCachedBytes}; the blobs used
 * least recently are dropped first. Concurrent requests for one SHA share a single download.
 */
const maxCachedBytes = 24 * 1024 * 1024;

type Bytes = Uint8Array<ArrayBuffer>;

const stored = new Map<string, Bytes>();
const pending = new Map<string, Promise<Bytes>>();
let storedBytes = 0;

function remember(sha: string, bytes: Bytes) {
  if (bytes.byteLength > maxCachedBytes / 4) return;
  const previous = stored.get(sha);
  if (previous) storedBytes -= previous.byteLength;
  stored.delete(sha);
  stored.set(sha, bytes);
  storedBytes += bytes.byteLength;
  for (const [oldest, value] of stored) {
    if (storedBytes <= maxCachedBytes) break;
    stored.delete(oldest);
    storedBytes -= value.byteLength;
  }
}

/** The blob's bytes: from the cache, or from `download` once, then cached. Callers get a copy. */
export async function cachedBlob(sha: string, download: () => Promise<Bytes>): Promise<Bytes> {
  const hit = stored.get(sha);
  if (hit) {
    // Most recently used goes last, so it is dropped last.
    stored.delete(sha);
    stored.set(sha, hit);
    return hit.slice();
  }
  let loading = pending.get(sha);
  if (!loading) {
    loading = download().then(
      (bytes) => {
        pending.delete(sha);
        remember(sha, bytes);
        return bytes;
      },
      (error: unknown) => {
        pending.delete(sha);
        throw error;
      },
    );
    pending.set(sha, loading);
  }
  return (await loading).slice();
}

/**
 * How many bytes one batch download may put in the cache before its blobs are read. It stays well
 * under the capacity, so the blobs stored first are not dropped by the ones stored after them.
 */
export const prefetchBudget = maxCachedBytes / 2;

/** Whether the blob is cached or already being downloaded, so a batch need not request it. */
export function hasCachedBlob(sha: string) {
  return stored.has(sha) || pending.has(sha);
}

/** Stores bytes fetched some other way, such as in a batch. The caller must have checked that they match the SHA. */
export function storeBlob(sha: string, bytes: Bytes) {
  if (!stored.has(sha)) remember(sha, bytes);
}

/** Empties the cache. Tests whose fake GitHub reuses SHAs for other content call it between cases. */
export function clearBlobCache() {
  stored.clear();
  pending.clear();
  storedBytes = 0;
}

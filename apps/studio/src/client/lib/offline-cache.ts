import type { z } from "zod";
import { GetLibraryResponse, GetSessionResponse } from "../../shared/api.zod.ts";
import type { LibraryIndex, Session } from "./api.ts";

/**
 * The last session and library index the server sent, kept in the browser so the next visit can
 * show them at once while the current ones load. They are only shown, never trusted: every
 * manuscript is still read from the server before it is edited, and saving checks the original.
 *
 * Entries are checked against the API's schema when read, so an entry of an older shape is
 * ignored. The prefix carries a version for the same reason.
 */
const prefix = "studio:cache:v1:";
const sessionKey = prefix + "session";
const libraryPrefix = prefix + "library:";

function load<T extends z.ZodType>(key: string, schema: T): z.output<T> | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return undefined;
    const parsed = schema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
    localStorage.removeItem(key);
  } catch {}
  return undefined;
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full or blocked; the app works without the cache.
  }
}

/** Removes the cached library indexes, except the one under `keep`. */
function removeLibraries(keep?: string) {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys)
      if (key?.startsWith(libraryPrefix) && key !== keep) localStorage.removeItem(key);
  } catch {}
}

/** Removes every cached library index, such as after signing out on a shared computer. */
export function clearLibraryCache() {
  removeLibraries();
}

/** Removes the cached session and libraries when the writer signs out. */
export function clearOfflineCache() {
  clearLibraryCache();
  try {
    localStorage.removeItem(sessionKey);
  } catch {}
}

export function cachedSession(): Session | undefined {
  return load(sessionKey, GetSessionResponse) ?? undefined;
}

export function storeSession(session: Session | null) {
  if (!session) return;
  save(sessionKey, session);
  // Without a login nothing of a repository may stay behind.
  if (!session.login) clearLibraryCache();
}

/** The cache key of a repository's library: one entry per repository and branch. */
export function libraryScope(session: Session | null | undefined) {
  if (!session?.repo || !session.branch) return null;
  return (session.online ? "online:" : "local:") + session.repo + ":" + session.branch;
}

export function cachedLibrary(scope: string | null): LibraryIndex | undefined {
  return scope ? load(libraryPrefix + scope, GetLibraryResponse) : undefined;
}

export function storeLibrary(scope: string | null, library: LibraryIndex) {
  if (!scope) return;
  // Only the latest repository is kept, so switching between many does not fill the storage.
  removeLibraries(libraryPrefix + scope);
  save(libraryPrefix + scope, library);
}

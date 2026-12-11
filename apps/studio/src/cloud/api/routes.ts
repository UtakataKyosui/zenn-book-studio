import {
  getOriginBranch,
  listBranches,
  listRepositories,
  selectRepository,
  writingKeys,
} from "./account.ts";
import type { PrivateHandler } from "./handler.ts";
import {
  getBookSnapshot,
  getImage,
  getLibrary,
  getPreview,
  getSource,
  getStyleGuide,
} from "./library.ts";
import { userSettings } from "../user-settings.ts";
import { writingAssist } from "./writing.ts";
import {
  createEntry,
  deleteChapter,
  putSource,
  renameBook,
  renameChapter,
  updateBookCover,
  uploadImage,
} from "./write.ts";

/**
 * The endpoints for a signed-in user, by `METHOD /path`. Each has a file under `routes/` that
 * serves it in the Worker; this table lets `worker.fetch` call the same handler in tests.
 * `tests/cloud/routes.test.ts` checks that the two agree.
 */
export const privateRoutes: Record<string, PrivateHandler> = {
  "GET /api/repositories": listRepositories,
  "GET /api/branches": listBranches,
  "PUT /api/repository": selectRepository,
  "GET /api/writing-keys": writingKeys,
  "PUT /api/writing-keys": writingKeys,
  "GET /api/settings": userSettings,
  "PUT /api/settings": userSettings,
  "GET /api/origin-branch": getOriginBranch,
  "GET /api/library": getLibrary,
  "GET /api/source": getSource,
  "GET /api/style-guide": getStyleGuide,
  "GET /api/book-snapshot": getBookSnapshot,
  "GET /api/preview": getPreview,
  "PUT /api/book-cover": updateBookCover,
  "PUT /api/image": uploadImage,
  "PUT /api/source": putSource,
  "POST /api/chapters/delete": deleteChapter,
  "POST /api/chapters/rename": renameChapter,
  "POST /api/books/rename": renameBook,
  "POST /api/books": createEntry,
  "POST /api/chapters": createEntry,
  "POST /api/writing-assist": writingAssist,
};

/** The route that answers a request: an exact `METHOD /path`, or the pictures under a prefix. */
export function findPrivateRoute(method: string, pathname: string): PrivateHandler | undefined {
  if (method === "GET" && (pathname.startsWith("/images/") || pathname.startsWith("/manuscripts/")))
    return getImage;
  return privateRoutes[method + " " + pathname];
}

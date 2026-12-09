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

/**
 * The endpoints that have their own file under `routes/`, by `METHOD /path`. `worker.ts` looks the
 * rest up by hand until they move too.
 */
export const privateRoutes: Record<string, PrivateHandler> = {
  "GET /api/repositories": listRepositories,
  "GET /api/branches": listBranches,
  "PUT /api/repository": selectRepository,
  "GET /api/writing-keys": writingKeys,
  "PUT /api/writing-keys": writingKeys,
  "GET /api/origin-branch": getOriginBranch,
  "GET /api/library": getLibrary,
  "GET /api/source": getSource,
  "GET /api/style-guide": getStyleGuide,
  "GET /api/book-snapshot": getBookSnapshot,
  "GET /api/preview": getPreview,
};

/** The route that answers a request: an exact `METHOD /path`, or the pictures under a prefix. */
export function findPrivateRoute(method: string, pathname: string): PrivateHandler | undefined {
  if (method === "GET" && (pathname.startsWith("/images/") || pathname.startsWith("/manuscripts/")))
    return getImage;
  return privateRoutes[method + " " + pathname];
}

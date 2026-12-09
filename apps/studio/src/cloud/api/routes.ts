import {
  getOriginBranch,
  listBranches,
  listRepositories,
  selectRepository,
  writingKeys,
} from "./account.ts";
import type { PrivateHandler } from "./handler.ts";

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
};

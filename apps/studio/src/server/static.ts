import { readFileSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { isAppRoutePath } from "../shared/app-route.ts";
import { send } from "./handler.ts";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".bin": "application/octet-stream",
  ".dict": "application/octet-stream",
  ".otf": "font/otf",
};

/**
 * Reads a file of the built client app. The paths of the app's screens serve index.html and
 * "/terms" serves terms.html, as Cloudflare's static assets do; anything outside the directory
 * is rejected.
 */
export function readClientFile(
  pathname: string,
  directory: string,
): { type: string; data: Buffer } | null {
  const name = pathname.slice(1);
  const relative = isAppRoutePath(pathname) ? "index.html" : extname(name) ? name : name + ".html";
  const type = types[extname(relative).toLowerCase()];
  if (!type) return null;
  const base = realpathSync(directory);
  let path: string;
  try {
    path = realpathSync(resolve(base, relative));
  } catch {
    return null;
  }
  if (!path.startsWith(base + sep) || !statSync(path).isFile()) return null;
  return { type, data: readFileSync(path) };
}

/**
 * Serves the built client for a request the API handler did not take.
 * Without `serviceWorker`, /sw.js is missing: a cached client would outlive an app update.
 * Errors become a 500 response so a missing or unreadable build cannot crash the server.
 */
export function serveClient(
  req: IncomingMessage,
  res: ServerResponse,
  directory: string,
  origin: string,
  serviceWorker = true,
) {
  try {
    const { pathname } = new URL(req.url ?? "/", origin);
    const file =
      req.method === "GET" && (serviceWorker || pathname !== "/sw.js")
        ? readClientFile(pathname, directory)
        : null;
    if (file) send(res, file.type, file.data);
    else send(res, "text/plain", "Not found", 404);
  } catch (error) {
    console.error(error);
    send(res, "text/plain", "Internal server error", 500);
  }
}

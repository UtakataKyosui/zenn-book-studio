import { readFileSync, realpathSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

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
};

/** Reads a file of the built client app. "/" serves index.html; anything outside the directory is rejected. */
export function readClientFile(
  pathname: string,
  directory: string,
): { type: string; data: Buffer } | null {
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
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

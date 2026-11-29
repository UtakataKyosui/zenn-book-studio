import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve, sep, extname } from "node:path";

const require = createRequire(import.meta.url);
const vendor = dirname(require.resolve("vditor/package.json"));
const types: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

export function readAsset(pathname: string, root: string): { type: string; data: Buffer } | null {
  let base: string, relative: string;
  if (pathname.startsWith("/vendor/vditor/dist/")) {
    base = resolve(vendor, "dist");
    relative = pathname.slice("/vendor/vditor/dist/".length);
  } else if (pathname.startsWith("/manuscripts/")) {
    base = root;
    relative = pathname.slice("/manuscripts/".length);
  } else if (pathname.startsWith("/images/")) {
    base = root;
    relative = pathname.slice(1);
  } else return null;
  const extension = extname(relative).toLowerCase();
  const type = types[extension];
  if (!type || (base === root && ![".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(extension)))
    throw Error("配信できないファイルです");
  const requested = resolve(base, relative);
  if (!requested.startsWith(resolve(base) + sep))
    throw Error("ファイルが配信ディレクトリの外にあります");
  try {
    const path = realpathSync(requested);
    if (!path.startsWith(realpathSync(base) + sep))
      throw Error("ファイルが配信ディレクトリの外にあります");
    return { type, data: readFileSync(path) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

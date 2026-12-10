// Installs the pinned Japanese fonts for Typst without apt (no package index refresh, no 100 MB package).
// Run on CI runners only; the font bytes come from the hash-checked cache in typst-assets.ts.
import { copyFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fetchTypstFonts } from "./typst-assets.ts";

const target = resolve(homedir(), ".local/share/fonts/studio-ci");
await mkdir(target, { recursive: true });
for (const font of await fetchTypstFonts())
  if (font.name.endsWith(".otf")) await copyFile(font.path, resolve(target, font.name));
console.log("Installed fonts to " + target);

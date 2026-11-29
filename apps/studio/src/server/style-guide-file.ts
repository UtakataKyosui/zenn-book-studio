import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  maxStyleGuideBytes,
  styleGuide,
  styleGuideLink,
  styleGuidePath,
  styleGuideTooLarge,
} from "../shared/style-guide.ts";

/** Reads the style guide under the manuscript root without following links, like manuscripts. */
export function readStyleGuide(root: string) {
  let path = root;
  let stat;
  for (const piece of styleGuidePath.split("/")) {
    path = join(path, piece);
    stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) throw Error(styleGuideLink);
  }
  if (!stat?.isFile()) return null;
  if (stat.size > maxStyleGuideBytes) throw Error(styleGuideTooLarge);
  return styleGuide(readFileSync(path));
}

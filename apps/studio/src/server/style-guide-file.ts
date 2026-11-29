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
  const [directory, file] = styleGuidePath.split("/");
  const parent = lstatSync(join(root, directory), { throwIfNoEntry: false });
  if (parent?.isSymbolicLink()) throw Error(styleGuideLink);
  // Checked first: lstat below a regular file fails with a message that contains the absolute path.
  if (!parent?.isDirectory()) return null;
  const path = join(root, directory, file);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw Error(styleGuideLink);
  if (!stat?.isFile()) return null;
  if (stat.size > maxStyleGuideBytes) throw Error(styleGuideTooLarge);
  return styleGuide(readFileSync(path));
}

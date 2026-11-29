import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { maxLintManifestBytes, repositoryLint } from "../shared/repository-lint.ts";

export function readRepositoryLint(root: string) {
  const path = join(root, "package.json");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > maxLintManifestBytes)
    return repositoryLint(null);
  return repositoryLint(readFileSync(path, "utf8"));
}

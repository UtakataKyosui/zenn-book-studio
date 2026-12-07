// The local entry's side of the server: manuscripts on disk.
// The Worker build leaves this file out (see remote.ts) because it uses node:fs.

import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Library } from "@utakatakyosui/zenn-book-core";
import { styleGuidePath } from "./shared.ts";
import type { ManuscriptSource } from "./source.ts";

const maxStyleGuideBytes = 1024 * 1024;

/** Reads the author's style guide under the manuscript root without following links. */
export function readStyleGuide(root: string) {
  const [directory, file] = styleGuidePath.split("/");
  const parent = lstatSync(join(root, directory), { throwIfNoEntry: false });
  if (parent?.isSymbolicLink()) throw Error("スタイルガイドにリンクは使えません");
  if (!parent?.isDirectory()) return null;
  const stat = lstatSync(join(root, directory, file), { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw Error("スタイルガイドにリンクは使えません");
  if (!stat?.isFile()) return null;
  if (stat.size > maxStyleGuideBytes)
    throw Error("スタイルガイドが大きすぎます。1 MB 以下にしてください");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      readFileSync(join(root, directory, file)),
    );
  } catch {
    throw Error("スタイルガイドを UTF-8 で保存してください");
  }
}

/** The manuscripts of a local `Library`; a missing file rejects with the `ENOENT` error of `node:fs`. */
export function createLocalSource(library: Library): ManuscriptSource {
  // The Library is synchronous, so its errors surface as rejections here.
  return {
    list: async () => library.list(),
    read: async (id) => library.read(id),
    styleGuide: async () => readStyleGuide(library.root),
  };
}

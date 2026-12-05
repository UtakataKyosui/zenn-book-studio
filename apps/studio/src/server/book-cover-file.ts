import { lstatSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { coverPath } from "../shared/book-cover.ts";
import type { CoverFilename } from "@utakatakyosui/zenn-book-core/config";

function directory(root: string, book: string) {
  coverPath(book);
  const dir = join(root, "books", book);
  if (
    ![join(root, "books"), dir].every((path) =>
      lstatSync(path, { throwIfNoEntry: false })?.isDirectory(),
    )
  )
    throw Error("本のフォルダーが見つかりません");
  if (!lstatSync(join(dir, "config.yaml"), { throwIfNoEntry: false })?.isFile())
    throw Error("本の設定が見つかりません");
  return dir;
}

function revision(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink())
    throw Error("リンクやフォルダーを表紙として使用できません");
  // A stat-based local revision avoids reading every image on each Dashboard refresh,
  // and still lets the UI report and replace an existing cover above the upload limit.
  return createHash("sha256")
    .update(`${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`)
    .digest("hex");
}

export function bookCovers(root: string, files: string[], filename: CoverFilename = "cover.png") {
  const covers: Record<string, string> = {};
  for (const id of files.filter((id) => /^books\/[^/]+\/config\.yaml$/.test(id))) {
    const book = id.split("/")[1];
    try {
      const value = revision(join(directory(root, book), filename));
      if (value) covers[book] = value;
    } catch {
      /* An unusable cover must not prevent editing the manuscripts. */
    }
  }
  return covers;
}

export function writeBookCover(
  root: string,
  book: string,
  bytes: Uint8Array,
  original: string | null,
) {
  const dir = directory(root, book);
  const path = join(dir, "cover.png");
  if (revision(path) !== original)
    throw Error("表紙が更新されています。画面を再読み込みしてからもう一度お試しください");
  const temporary = join(dir, `.cover-${randomUUID()}.png`);
  try {
    writeFileSync(temporary, bytes, { flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

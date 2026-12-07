import { linkSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { newImagePath, type ImageExtension } from "../shared/image-upload.ts";

/** Saves an image as images/<name> in the repository, never replacing a file that is already there. */
export function writeImage(
  root: string,
  name: string,
  bytes: Uint8Array,
  extension: ImageExtension,
) {
  const dir = join(root, "images");
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) mkdirSync(dir);
  else if (!stat.isDirectory() || stat.isSymbolicLink())
    throw Error("images がフォルダーではないため、画像を保存できません");
  const path = newImagePath(
    name,
    extension,
    (candidate) => !!lstatSync(join(root, candidate), { throwIfNoEntry: false }),
  );
  const temporary = join(dir, `.upload-${randomUUID()}`);
  try {
    writeFileSync(temporary, bytes, { flag: "wx" });
    // A hard link fails when the name appeared meanwhile, which a rename would silently replace.
    linkSync(temporary, join(root, path));
  } finally {
    rmSync(temporary, { force: true });
  }
  return "/" + path;
}

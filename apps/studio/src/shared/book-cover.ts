import type { CoverFilename } from "@utakatakyosui/zenn-book-core/config";

export const maxCoverBytes = 4 * 1024 * 1024;
export const coverPath = (book: string, filename: CoverFilename = "cover.png") => {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(book)) throw Error("本のIDを確認してください");
  return `books/${book}/${filename}`;
};
export const coverUrl = (book: string, revision: string, filename?: CoverFilename) =>
  `/manuscripts/${coverPath(book, filename)}?revision=${encodeURIComponent(revision)}`;

export function coverBase64(bytes: Uint8Array) {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 32768)
    binary += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(binary);
}

export function validateCover(bytes: Uint8Array) {
  if (bytes.length > maxCoverBytes) throw Error("表紙は4MB以下のPNG画像を選んでください");
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || signature.some((value, index) => bytes[index] !== value))
    throw Error("表紙はPNG画像を選んでください");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16),
    height = view.getUint32(20);
  if (
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452 ||
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    width * height > 32_000_000
  )
    throw Error("表紙画像のサイズを確認してください（各辺8192px・3200万画素まで）");
}

export function decodeCover(value: string) {
  if (value.length > Math.ceil(maxCoverBytes / 3) * 4)
    throw Error("表紙は4MB以下のPNG画像を選んでください");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    throw Error("表紙の画像データを確認してください");
  }
  validateCover(bytes);
  return bytes;
}

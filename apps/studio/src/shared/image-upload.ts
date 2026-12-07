export const maxImageBytes = 4 * 1024 * 1024;

export type ImageExtension = "png" | "jpg" | "gif" | "webp";

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);

/** The image format of `bytes`, read from its signature rather than from the file name. */
export function detectImage(bytes: Uint8Array): ImageExtension {
  if (bytes.length > maxImageBytes) throw Error("画像は4MB以下のファイルを選んでください");
  if (startsWith(bytes, [137, 80, 78, 71, 13, 10, 26, 10])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return "webp";
  throw Error("画像は PNG・JPEG・GIF・WebP のいずれかを選んでください");
}

export function decodeImage(value: string) {
  if (value.length > Math.ceil(maxImageBytes / 3) * 4)
    throw Error("画像は4MB以下のファイルを選んでください");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    throw Error("画像データを確認してください");
  }
  return { bytes, extension: detectImage(bytes) };
}

/** The file name without its extension, reduced to what Zenn accepts in an image path. */
export function imageStem(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const stem = base
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return stem || "image";
}

/** `images/<stem>.<extension>`, or the first `<stem>-<n>` that is not taken, so nothing is overwritten. */
export function newImagePath(
  name: string,
  extension: ImageExtension,
  exists: (path: string) => boolean,
) {
  const stem = imageStem(name);
  let path = `images/${stem}.${extension}`;
  for (let count = 2; exists(path); count++) path = `images/${stem}-${count}.${extension}`;
  return path;
}

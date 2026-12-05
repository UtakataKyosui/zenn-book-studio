import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

function headerDocument(metadata: string) {
  const document = parseDocument(
    metadata.slice(metadata.indexOf("\n") + 1, metadata.lastIndexOf("---")),
  );
  if (document.errors.length) return null;
  try {
    const value = document.toJS();
    if (value !== null && (typeof value !== "object" || Array.isArray(value))) return null;
    return document;
  } catch {
    return null;
  }
}

export function chapterFree(metadata: string): boolean | null {
  const document = headerDocument(metadata);
  return document === null ? null : document.get("free") === true;
}

export function setChapterFree(metadata: string, free: boolean) {
  const document = headerDocument(metadata);
  if (!document) throw Error("チャプターのYAMLヘッダーを確認してください");
  document.set("free", free);
  const newline = metadata.includes("\r\n") ? "\r\n" : "\n";
  const bom = metadata.startsWith("\uFEFF") ? "\uFEFF" : "";
  const end = !metadata || metadata.endsWith("\n") ? newline : "";
  return bom + "---" + newline + document.toString().replaceAll("\n", newline) + "---" + end;
}

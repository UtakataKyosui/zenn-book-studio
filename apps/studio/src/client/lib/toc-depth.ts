import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

export type TocDepth = 0 | 1 | 2 | 3;

function configDocument(configText: string) {
  const document = parseDocument(configText);
  if (document.errors.length) return null;
  try {
    const value = document.toJS();
    if (value !== null && (typeof value !== "object" || Array.isArray(value))) return null;
    return document;
  } catch {
    return null;
  }
}

export function isTocDepth(value: unknown): value is TocDepth {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function bookTocDepth(configText: string): TocDepth | null {
  const document = configDocument(configText);
  if (!document) return null;
  const value = document.get("toc_depth");
  return isTocDepth(value) ? value : 2;
}

export function setBookTocDepth(configText: string, depth: TocDepth) {
  const document = configDocument(configText);
  if (!document) throw Error("本の設定（config.yaml）を確認してください");
  document.set("toc_depth", depth);
  const newline = configText.includes("\r\n") ? "\r\n" : "\n";
  const bom = configText.startsWith("\uFEFF") ? "\uFEFF" : "";
  const formatted = document.toString().replaceAll("\n", newline);
  return (
    bom +
    (configText && !configText.endsWith("\n") ? formatted.replace(/(?:\r\n|\n)$/, "") : formatted)
  );
}

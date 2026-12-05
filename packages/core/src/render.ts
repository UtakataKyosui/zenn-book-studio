import markdownHtml from "zenn-markdown-html";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";

export function renderZenn(source: string, options?: Parameters<typeof markdownHtml>[1]) {
  return markdownHtml(splitManuscript(source).body, options);
}

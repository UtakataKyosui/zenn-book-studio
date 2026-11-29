import markdownHtml from "zenn-markdown-html";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";

export function renderZenn(source: string) {
  return markdownHtml(splitManuscript(source).body);
}

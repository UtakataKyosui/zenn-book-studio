import markdownHtml from "zenn-markdown-html";

export function renderZenn(source: string) {
  return markdownHtml(source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ""));
}

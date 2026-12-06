import { renderZenn } from "@utakatakyosui/zenn-book-core/render";
import mathCss from "katex/dist/katex.min.css?inline";
import previewCss from "./browser-preview.css?inline";
import embedBridgeUrl from "./zenn-embed-bridge.js?worker&url";
import mathScriptUrl from "./zenn-math-frame.ts?worker&url";

const embedOrigin = "https://embed.zenn.studio";

function chapterContents(content: DocumentFragment, depth: number) {
  if (depth < 1 || depth > 3) return "";
  const levels = ["h1[id]", "h2[id]", "h3[id]"].slice(0, depth);
  const headings = content.querySelectorAll(levels.join(","));
  if (!headings.length) return "";
  const nav = document.createElement("nav");
  nav.className = "chapter-contents";
  nav.setAttribute("aria-label", "チャプターの目次");
  const title = document.createElement("strong");
  title.textContent = "チャプターの目次";
  const list = document.createElement("ul");
  for (const heading of headings) {
    const item = document.createElement("li");
    item.style.marginInlineStart = Number(heading.tagName.slice(1)) - 1 + "em";
    const link = document.createElement("a");
    // A bare fragment would resolve relative to the manuscript <base> URL.
    link.href = "about:srcdoc#" + encodeURIComponent(heading.id);
    link.textContent = heading.textContent?.trim() || heading.id;
    item.append(link);
    list.append(item);
  }
  nav.append(title, list);
  return nav.outerHTML;
}

export async function browserPreview(id: string, source: string, tocDepth = 0) {
  if (!/^(articles\/|books\/)[a-z0-9/_.-]+\.md$/.test(id))
    throw Error("原稿のパスが正しくありません");
  const base = window.location.origin + "/manuscripts/" + id.slice(0, id.lastIndexOf("/") + 1);
  const html = await renderZenn(source, navigator.onLine ? { embedOrigin } : undefined);
  const template = document.createElement("template");
  template.innerHTML = html;
  const hasZennEmbed = template.content.querySelector(`iframe[src^="${embedOrigin}/"]`);
  const hasMath = template.content.querySelector("embed-katex");
  const scriptNonce = hasZennEmbed || hasMath ? crypto.randomUUID() : undefined;
  // The srcdoc frame has its own styles and may be opened offline.
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; font-src 'self' data:; frame-src ${embedOrigin}; script-src ${scriptNonce ? `'nonce-${scriptNonce}'` : "'none'"}">
  <base href="${base}">
  <style>${previewCss}</style>
  ${hasZennEmbed ? `<script nonce="${scriptNonce}" src="${embedBridgeUrl}"></script>` : ""}
  ${hasMath ? `<style id="katex-css">${mathCss}</style><script type="module" nonce="${scriptNonce}" src="${mathScriptUrl}"></script>` : ""}
</head>
<body>
  ${chapterContents(template.content, tocDepth)}
  <article class="znc">${html}</article>
</body>
</html>`;
}

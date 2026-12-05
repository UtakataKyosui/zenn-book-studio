import { renderZenn } from "@utakatakyosui/zenn-book-core/render";

function chapterContents(html: string, depth: number) {
  if (depth < 1 || depth > 3) return "";
  const template = document.createElement("template");
  template.innerHTML = html;
  const levels = ["h1[id]", "h2[id]", "h3[id]"].slice(0, depth);
  const headings = template.content.querySelectorAll(levels.join(","));
  if (!headings.length) return "";
  const nav = document.createElement("nav");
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
  const html = await renderZenn(source);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'"><base href="${base}"><style>
    body{margin:24px;font:16px/1.9 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%}pre{padding:16px;background:#f3f5f7;overflow:auto}code{font-family:monospace}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px}blockquote{border-left:4px solid #ccc;padding-left:16px}.msg{padding:16px;background:#fff4d5}
    </style></head><body class="znc">${chapterContents(html, tocDepth)}${html}</body></html>`;
}

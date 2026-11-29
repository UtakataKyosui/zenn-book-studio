import { renderZenn } from "@utakatakyosui/zenn-book-core/render";

export async function browserPreview(id: string, source: string) {
  if (!/^(articles\/|books\/)[a-z0-9/_.-]+\.md$/.test(id))
    throw Error("原稿のパスが正しくありません");
  const base = window.location.origin + "/manuscripts/" + id.slice(0, id.lastIndexOf("/") + 1);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'"><base href="${base}"><style>
    body{margin:24px;font:16px/1.9 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%}pre{padding:16px;background:#f3f5f7;overflow:auto}code{font-family:monospace}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px}blockquote{border-left:4px solid #ccc;padding-left:16px}.msg{padding:16px;background:#fff4d5}
    </style></head><body class="znc">${await renderZenn(source)}</body></html>`;
}

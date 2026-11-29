export interface LibraryIndex {
  files: string[];
  /** Base URL of the zenn-cli preview server. */
  zenn: string;
  online?: boolean;
  pdf?: boolean;
}

async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error(await response.text());
  return response;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  library: async (): Promise<LibraryIndex> => (await request("/api/library")).json(),
  read: async (id: string) => (await request("/api/source?id=" + encodeURIComponent(id))).text(),
  write: (id: string, source: string, original: string | null) =>
    request("/api/source?id=" + encodeURIComponent(id), json("PUT", { source, original })),
  createBook: (slug: string, title: string) => request("/api/books", json("POST", { slug, title })),
  createChapter: async (slug: string, chapter: string, title: string): Promise<string> =>
    (await (await request("/api/chapters", json("POST", { slug, chapter, title }))).json()).id,
  bookPdf: async (slug: string, online = false) => {
    if (!online) return (await request("/api/book.pdf?book=" + encodeURIComponent(slug))).blob();
    const input = await (
      await request("/api/book-snapshot?book=" + encodeURIComponent(slug))
    ).json();
    const { browserPdf } = await import("./browser-pdf.ts");
    return browserPdf(input);
  },
  preview: async (id: string): Promise<{ id: string; source: string }> =>
    (await request("/api/preview?id=" + encodeURIComponent(id))).json(),
};

export const bookOf = (id: string) => (id.startsWith("books/") ? id.split("/")[1] : "");

export const defaultPrintSettings =
  'size: B5\ntitle: ""\nauthor: ""\nedition: ""\ncolophon: |\n  発行サークル・連絡先など\n';

export function templateFor(id: string) {
  if (id.endsWith("/print.yaml")) return defaultPrintSettings;
  if (id.endsWith("config.yaml"))
    return 'title: 新しい本\nsummary: ""\ntopics: []\npublished: false\nprice: 0\nchapters: []\n';
  if (id.startsWith("articles/"))
    return '---\ntitle: 新しい記事\nemoji: "📘"\ntype: tech\ntopics: []\npublished: false\n---\n\n';
  return "---\ntitle: 新しい章\n---\n\n";
}

export const newFilePattern =
  /^(articles\/[a-z0-9][a-z0-9._-]*\.md|books\/[a-z0-9][a-z0-9._-]*\/((config|print)\.yaml|[a-z0-9][a-z0-9._-]*\.md))$/;

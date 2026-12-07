import { defineConfig } from "blume";

export default defineConfig({
  title: "Zenn Book Studio",
  description: "Zennの記事と本をWYSIWYGで編集し、技術書典向けの本文PDFまで確認するCMS。",
  deployment: {
    site: "https://utakatakyosui.github.io",
    base: "/zenn-book-studio",
  },
  github: {
    owner: "UtakataKyosui",
    repo: "zenn-book-studio",
  },
});

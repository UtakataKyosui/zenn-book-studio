import { expect, test } from "vite-plus/test";
import { ManuscriptSession, type MarkdownEditor } from "../../src/client/lib/session.ts";
import { chapterFree, setChapterFree } from "../../src/client/lib/chapter-access.ts";
import { bookTocDepth, setBookTocDepth } from "../../src/client/lib/toc-depth.ts";

/** Mimics a WYSIWYG editor that normalizes Markdown on input. */
function fakeEditor(): MarkdownEditor & { value: string } {
  return {
    value: "",
    setValue(markdown) {
      this.value = markdown.replace(/\*(.+?)\*/g, "_$1_").trimEnd() + "\n";
    },
    getValue() {
      return this.value;
    },
  };
}

const source = "---\r\ntitle: 章\r\n---\r\n\n*強調*  の本文\n\n:::message alert\n注意\n:::\n";

test("未編集なら整形済みのエディタ出力ではなく元の原稿を返す", () => {
  const editor = fakeEditor();
  const session = new ManuscriptSession("books/demo/intro.md", source);
  expect(session.show("visual", editor)).toBe("visual");
  expect(session.metadata).toBe("---\r\ntitle: 章\r\n---\r\n");
  expect(session.current()).toBe(source);
  expect(session.dirty()).toBe(false);
  expect(session.show("source", editor)).toBe("source");
  expect(session.current()).toBe(source);
});

test("編集後はZenn記法とYAMLヘッダーを復元し、保存後は未変更に戻る", () => {
  const editor = fakeEditor();
  const session = new ManuscriptSession("books/demo/intro.md", source);
  session.show("visual", editor);
  editor.value = editor.value.replace("の本文", "の本文を追記");
  const edited = session.current();
  expect(edited).toMatch(/^---\r\ntitle: 章\r\n---\r\n/);
  expect(edited).toMatch(/を追記/);
  expect(edited).toMatch(/:::message alert\n注意\n:::\n/);
  expect(session.dirty()).toBe(true);
  session.markSaved(edited);
  expect(session.dirty()).toBe(false);
});

test("Markdown以外とエディタが無い場合はソース編集にする", () => {
  const config = new ManuscriptSession("books/demo/config.yaml", "title: 本\n");
  expect(config.show("visual", fakeEditor())).toBe("source");
  const chapter = new ManuscriptSession("articles/new.md", null, "---\ntitle: 新しい記事\n---\n");
  expect(chapter.show("visual", null)).toBe("source");
  expect(chapter.dirty()).toBe(true);
  chapter.setSource("本文");
  expect(chapter.current()).toBe("本文");
});

test("無料公開を切り替えてもフロントマターの他の項目と編集中の本文は残る", () => {
  const old = "\uFEFF---\r\ntitle: 章 # コメント\r\n---\r\n\r\n*強調*";
  const editor = fakeEditor();
  const session = new ManuscriptSession("books/demo/intro.md", old);
  session.show("visual", editor);
  expect(chapterFree(session.currentMetadata)).toBe(false);
  editor.value += "編集中の本文\n";
  session.updateMetadata((metadata) => setChapterFree(metadata, true));
  expect(chapterFree(session.currentMetadata)).toBe(true);
  expect(session.current()).toMatch(/^\uFEFF---\r\ntitle: 章 # コメント\r\nfree: true\r\n---\r\n/);
  expect(session.current()).toContain("編集中の本文");
  expect(session.dirty()).toBe(true);
  session.show("source", null);
  session.updateMetadata((metadata) => setChapterFree(metadata, false));
  expect(session.current()).toContain("free: false\r\n");
  expect(session.current()).toContain("編集中の本文");
  const empty = new ManuscriptSession("books/demo/empty.md", "---\n---\n本文");
  empty.updateMetadata((metadata) => setChapterFree(metadata, true));
  expect(empty.current()).toBe("---\nfree: true\n---\n本文");
  expect(chapterFree("---\nfree: [\n---\n")).toBeNull();
});

test("toc_depthを切り替えてもconfig.yamlの他の項目とコメントは残る", () => {
  const original = "\uFEFFtitle: 本 # コメント\r\nchapters: []\r\n";
  expect(bookTocDepth(original)).toBe(2);
  const updated = setBookTocDepth(original, 1);
  expect(updated).toBe("\uFEFFtitle: 本 # コメント\r\nchapters: []\r\ntoc_depth: 1\r\n");
  expect(bookTocDepth(updated)).toBe(1);
  expect(setBookTocDepth(updated, 0)).toContain("toc_depth: 0\r\n");
  expect(bookTocDepth("toc_depth: [\n")).toBeNull();
});

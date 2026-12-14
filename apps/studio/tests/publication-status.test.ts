import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { libraryMetadata, publicationStatus } from "../src/shared/publication-status.ts";

test("記事のtypeと記事・本のtopicsを読み取り、不正なtopicsを除外する", async () => {
  const sources: Record<string, string> = {
    "articles/tech.md":
      "---\ntype: tech\ntopics: [React, TypeScript, React, 42, null, '']\npublished_at: '2026-01-02 09:00'\n---\n本文",
    "articles/idea.md": "---\ntype: idea\ntopics: invalid\n---\n",
    "books/demo/config.yaml": "topics: [React, Zenn]\npublished: false\n",
  };
  const result = await libraryMetadata(Object.keys(sources), (id) => sources[id]!);
  assert.deepEqual(result.manuscriptMetadata["articles/tech.md"], {
    published: undefined,
    type: "tech",
    publicationName: undefined,
    topics: ["React", "TypeScript"],
    publishedAt: "2026-01-02 09:00",
  });
  assert.equal(result.manuscriptMetadata["articles/idea.md"]?.type, "idea");
  assert.deepEqual(result.manuscriptMetadata["articles/idea.md"]?.topics, []);
  assert.deepEqual(result.manuscriptMetadata["books/demo/config.yaml"]?.topics, ["React", "Zenn"]);
  assert.deepEqual(result.publicationStatus, { "books/demo/config.yaml": false });
});

test("記事と本の公開設定を読み、欠落・不正・読み込み失敗を未公開と混同しない", async () => {
  const sources: Record<string, string> = {
    "articles/public.md": "---\ntitle: 記事\npublished: true\n---\n本文",
    "articles/draft.md": "\uFEFF---\r\npublished: false\r\n---\r\n本文",
    "books/public/config.yaml": "published: true\n",
    "books/draft/config.yaml": "published: false\n",
    "articles/missing.md": "---\ntitle: 記事\n---\n本文",
    "articles/string.md": '---\npublished: "false"\n---\n',
    "articles/invalid.md": "---\npublished: [\n---\n",
    "articles/no-header.md": "published: true",
    "books/invalid/config.yaml": "published: [",
    "books/public/chapter.md": "published: false",
  };
  assert.deepEqual(
    await publicationStatus([...Object.keys(sources), "articles/unreadable.md"], (id) => {
      if (!(id in sources)) throw new Error("Cannot read");
      return sources[id]!;
    }),
    {
      "articles/public.md": true,
      "articles/draft.md": false,
      "books/public/config.yaml": true,
      "books/draft/config.yaml": false,
    },
  );
});

test("記事の publication_name を読み取り、空や不正な値は無いものとして扱う", async () => {
  const sources: Record<string, string> = {
    "articles/work.md": "---\npublication_name: acme\n---\n",
    "articles/blank.md": "---\npublication_name: '  '\n---\n",
    "articles/number.md": "---\npublication_name: 1\n---\n",
    "articles/none.md": "---\ntitle: x\n---\n",
  };
  const result = await libraryMetadata(Object.keys(sources), (id) => sources[id]!);
  assert.equal(result.manuscriptMetadata["articles/work.md"]?.publicationName, "acme");
  assert.equal(result.manuscriptMetadata["articles/blank.md"]?.publicationName, undefined);
  assert.equal(result.manuscriptMetadata["articles/number.md"]?.publicationName, undefined);
  assert.equal(result.manuscriptMetadata["articles/none.md"]?.publicationName, undefined);
});

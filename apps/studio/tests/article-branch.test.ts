import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import {
  articleBranch,
  articleBranchMismatch,
  articleSaveMismatch,
  draftBranch,
  withArticleBranch,
} from "../src/shared/article-branch.ts";
import { templateFor } from "../src/client/lib/api.ts";

const draft = (branch: string, published = false) =>
  `---\ntitle: 記事\nstudio_branch: ${branch}\npublished: ${published}\n---\n\n本文\n`;

test("新しい記事のYAMLヘッダーに作成元のブランチを記録する", () => {
  const source = templateFor("articles/a.md", "article/my-post");
  assert.equal(articleBranch(source), "article/my-post");
  assert.match(source, /published: false\nstudio_branch: "article\/my-post"\n---\n/);
  assert.equal(articleBranch(templateFor("articles/a.md")), null);
  assert.equal(withArticleBranch("本文だけ", "main"), "本文だけ");
});

test("執筆中の記事は作成元のブランチでだけ保存できる", () => {
  assert.equal(articleBranchMismatch("articles/a.md", draft("article/x"), "article/x"), null);
  assert.match(
    articleBranchMismatch("articles/a.md", draft("article/x"), "main") ?? "",
    /article\/x/,
  );
  assert.ok(articleBranchMismatch("articles/a.md", draft("article/x"), null));
  // Published articles, other files and articles without a branch are not tied to a branch.
  assert.equal(draftBranch(draft("article/x", true)), null);
  assert.equal(articleBranchMismatch("books/b/c.md", draft("article/x"), "main"), null);
  assert.equal(articleBranchMismatch("articles/a.md", templateFor("articles/a.md"), "main"), null);
});

test("保存済みの原稿と新しい本文のどちらかが別ブランチなら保存を止める", () => {
  const plain = templateFor("articles/a.md");
  assert.ok(articleSaveMismatch("articles/a.md", plain, draft("article/x"), "main"));
  assert.ok(articleSaveMismatch("articles/a.md", draft("article/x"), plain, "main"));
  assert.ok(articleSaveMismatch("articles/a.md", draft("article/x"), null, "main"));
  assert.equal(articleSaveMismatch("articles/a.md", plain, draft("main"), "main"), null);
});

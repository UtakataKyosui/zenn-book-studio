import { expect, test } from "vite-plus/test";
import { diffSegments, lineDiff, mergeSegments } from "../../src/client/lib/line-diff.ts";
import { preservedLabel } from "../../src/client/lib/preserved-label.ts";

test("推敲案の差分は変わった行だけを追加と削除で示す", () => {
  expect(lineDiff("一行目\n二行目\n三行目\n", "一行目\n2行目\n三行目\n四行目")).toEqual([
    { kind: "same", text: "一行目" },
    { kind: "added", text: "2行目" },
    { kind: "removed", text: "二行目" },
    { kind: "same", text: "三行目" },
    { kind: "added", text: "四行目" },
  ]);
  expect(lineDiff("同じ\r\n", "同じ")).toEqual([{ kind: "same", text: "同じ" }]);
});

test("WYSIWYGで保持するZenn記法に種類と中身のラベルを付ける", () => {
  expect(preservedLabel(":::message alert\n注意してください\n:::\n")).toBe(
    "警告メッセージ「注意してください」",
  );
  expect(preservedLabel(":::message\nお知らせ\n:::")).toBe("メッセージ「お知らせ」");
  expect(preservedLabel(":::details 詳しく\n本文\n:::")).toBe("折りたたみ「詳しく」");
  expect(preservedLabel("```js:demo.js\nconsole.log(1)\n```")).toBe("コード（demo.js）");
  expect(preservedLabel("$$\na^2\n$$")).toBe("数式ブロック");
  expect(preservedLabel("@[youtube](https://youtu.be/x)")).toBe("埋め込み（youtube）");
  expect(preservedLabel("<details>\n</details>")).toBe("HTML");
  expect(preservedLabel("![図](/a.png =250x)")).toBe("画像（幅指定あり）");
  expect(preservedLabel(":::message\n" + "長".repeat(50) + "\n:::")).toBe(
    "メッセージ「" + "長".repeat(40) + "…」",
  );
});

test("長い原稿の差分も一定のメモリで求め、前後の一致行を残す", () => {
  const before = Array.from({ length: 30_000 }, (_, i) => "a" + i).join("\n");
  const after = Array.from({ length: 30_000 }, (_, i) => "b" + i).join("\n");
  const lines = lineDiff("先頭\n" + before + "\n末尾", "先頭\n" + after + "\n末尾");
  expect(lines[0]).toEqual({ kind: "same", text: "先頭" });
  expect(lines.at(-1)).toEqual({ kind: "same", text: "末尾" });
  expect(lines.filter((line) => line.kind === "removed")).toHaveLength(30_000);
  expect(lines.filter((line) => line.kind === "added")).toHaveLength(30_000);
});

test("提案の差分を変更ごとに分け、取り込む変更だけを本文に合成する", () => {
  const before = "見出し\n古い一行\n共通\n古い二行\n末尾";
  const after = "見出し\n新しい一行\n共通\n新しい二行\n末尾\n追記";
  const segments = diffSegments(before, after);
  expect(segments.filter((segment) => segment.kind === "change")).toEqual([
    { kind: "change", removed: ["古い一行"], added: ["新しい一行"] },
    { kind: "change", removed: ["古い二行"], added: ["新しい二行"] },
    { kind: "change", removed: [], added: ["追記"] },
  ]);
  expect(mergeSegments(segments, [true, true, true])).toBe(after);
  expect(mergeSegments(segments, [false, false, false])).toBe(before);
  expect(mergeSegments(segments, [false, true, false])).toBe(
    "見出し\n古い一行\n共通\n新しい二行\n末尾",
  );
  expect(diffSegments("同じ\n", "同じ")).toEqual([{ kind: "same", lines: ["同じ"] }]);
});

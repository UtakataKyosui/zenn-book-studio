import { protectMarkdown, restoreMarkdown, splitManuscript, type ProtectedBlock } from "./index.ts";

/** Why a model's suggestion cannot replace the manuscript body. */
export type SuggestionFailure = "zenn-notation" | "yaml-header";

/** The Zenn blocks of a body in order, with line endings normalized for comparison. */
export const protectedSources = (markdown: string) =>
  protectMarkdown(markdown, "suggestion").blocks.map(({ raw }) =>
    raw.replaceAll("\r\n", "\n").replace(/\n$/, ""),
  );

/**
 * Restores markers for `blocks` if they are intact, then checks the suggestion.
 * A rewrite must keep every Zenn block of `original`, unchanged and in order.
 * Continued text and other additions only need to stay free of a YAML header.
 */
export function checkSuggestion(
  original: string,
  suggestion: string,
  options: { preserveNotation: boolean; blocks?: ProtectedBlock[] },
): { text: string } | { failure: SuggestionFailure } {
  if (options.blocks?.length) {
    try {
      suggestion = restoreMarkdown(suggestion, options.blocks).trim();
    } catch {
      // The model may have expanded the markers itself; the order check below decides.
    }
  }
  if (splitManuscript(suggestion).metadata) return { failure: "yaml-header" };
  if (options.preserveNotation) {
    const expected = protectedSources(original);
    let next = 0;
    for (const block of protectedSources(suggestion)) {
      if (block === expected[next]) next++;
    }
    if (next !== expected.length) return { failure: "zenn-notation" };
  }
  return { text: suggestion };
}

/** Describes which markers a suggestion that failed the Zenn notation check got wrong. */
export function notationProblem(blocks: ProtectedBlock[], marked: string) {
  const lines = marked.split("\n").map((line) => line.trim());
  const problems = blocks.flatMap(({ id }) => {
    const count = lines.filter((line) => line === id).length;
    if (count === 0) return [`目印 ${id} がありません。`];
    if (count > 1) return [`目印 ${id} が${count}回出てきます。`];
    return [];
  });
  return problems.length
    ? problems.join("\n")
    : "目印の順序が原稿と違うか、目印の中身が本文に展開されています。";
}

/** What an edit of a Zenn technical article must keep. */
export const technicalEditingGuide =
  "原稿の技術的な意味、手順と前提条件、コードの挙動、リンク先、Zenn 固有の記法を保持してください。バージョン、測定結果、出典を推測で補わないでください。表記と用語を揃え、原稿と同じ文体で書いてください。";

/**
 * Zenn's own Markdown notation, summarized from https://zenn.dev/zenn/articles/markdown-guide.
 * Models otherwise treat these as plain text.
 */
export const zennNotationGuide = [
  "原稿は Zenn の Markdown です。通常の Markdown に加えて、次の Zenn 独自記法があります。",
  "- :::message と ::: で囲むとメッセージ枠、:::message alert は警告枠になります。:::details タイトル は折りたたみです。入れ子にするときは外側を ::::（コロン4つ）にします。",
  "- コードブロックは ```js:ファイル名 で言語とファイル名を指定します。```diff js は差分のハイライトで、行頭の + - が意味を持ちます。```mermaid は図、```html-embed は HTML と CSS の図として表示されます。",
  "- 前後を空行で挟んだ URL だけの行はリンクカードや埋め込みになります（GitHub のファイル、X のポスト、YouTube など）。@[card](URL)、@[gist](URL)、@[codepen](URL)、@[speakerdeck](ID) などの埋め込み記法もあります。",
  "- 画像は ![alt](URL =250x) で幅を指定でき、直後の行の *テキスト* はキャプションになります。",
  "- $$ で囲むと KaTeX の数式ブロック、$...$ はインライン数式です。脚注は [^1] と [^1]: 内容、またはインラインの ^[内容] で書きます。",
  "- <!-- --> は公開ページに表示されない著者用のメモです。HTML タグは <br> 以外は表示されません。",
  "これらの記法は崩さず、URL を普通の文中に埋めてカードを消したり、::: の閉じを失ったりしないでください。",
].join("\n");

export interface ProtectedBlock {
  id: string;
  raw: string;
}

// Shared by the browser editor and PDF conversion. Front matter stays byte-for-byte intact.
export function splitManuscript(source: string): { metadata: string; body: string } {
  const match = /^(?:\uFEFF)?---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$)/.exec(source);
  return { metadata: match?.[0] || "", body: source.slice(match?.[0].length || 0) };
}

function fence(line: string) {
  return /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r?\n$|\r$/, ""));
}

function hasSizedImage(line: string) {
  // Any image opening before a closing bracket belongs to the same bracket-delimited run.
  let start = 0;
  for (const match of line.matchAll(/\]/g)) {
    const end = match.index;
    if (line[end + 1] === "(" && line.slice(start, end).includes("!["))
      return /\s=\d/.test(line.slice(end + 2));
    start = end + 1;
  }
  return false;
}

const mathFence = /^ {0,3}\$\$\s*$/;
// CommonMark HTML blocks that end at a blank line (a block-level tag, or a complete tag alone on its line),
// and the kinds that start with a fixed marker. A line that only begins with an inline tag or an autolink is text.
const htmlBlockStart =
  /^ {0,3}(?:<(?:!|\?|script|pre|style|textarea)|<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)|(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w:.-]*(?:\s*=\s*(?:[^"'=<>`\s]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)\s*$)/i;

// Keep non-standard Zenn blocks out of the WYSIWYG conversion pipeline.
export function protectMarkdown(
  body: string,
  token: string = globalThis.crypto.randomUUID(),
): { markdown: string; blocks: ProtectedBlock[] } {
  const lines = body.match(/[^\n]*\n|[^\n]+$/g) || [];
  const blocks: ProtectedBlock[] = [];
  let markdown = "";
  for (let i = 0; i < lines.length; i++) {
    const start = i;
    const opening = fence(lines[i]);
    let special = false;
    if (opening) {
      for (i++; i < lines.length; i++) {
        const end = fence(lines[i]);
        if (
          end &&
          end[1][0] === opening[1][0] &&
          end[1].length >= opening[1].length &&
          !end[2].trim()
        )
          break;
      }
      i = Math.min(i, lines.length - 1);
      special = /:/.test(opening[2]); // Zenn's code filename notation.
    } else if (/^ {0,3}:::/.test(lines[i])) {
      const containers = [/^\s*(:{3,})/.exec(lines[i])![1].length];
      let code: RegExpExecArray | null | undefined;
      for (i++; i < lines.length; i++) {
        const f = fence(lines[i]);
        if (f) {
          if (!code) code = f;
          else if (f[1][0] === code[1][0] && f[1].length >= code[1].length && !f[2].trim())
            code = null;
        }
        if (code || f) continue;
        const container = /^\s*(:{3,})(.*)$/.exec(lines[i].replace(/\r?\n$|\r$/, ""));
        if (container) {
          if (container[2].trim()) containers.push(container[1].length);
          else if (container[1].length === containers.at(-1)) containers.pop();
        }
        if (!containers.length) break;
      }
      i = Math.min(i, lines.length - 1);
      special = true;
    } else if (/^ {0,3}@\[/.test(lines[i]) || hasSizedImage(lines[i])) {
      // An embed or a sized image is one line; the lines after it are ordinary paragraph text.
      special = true;
    } else if (mathFence.test(lines[i])) {
      // A math block runs to the closing `$$`. Without one Zenn shows a paragraph, so nothing is protected.
      let end = i + 1;
      while (end < lines.length && !mathFence.test(lines[end])) end++;
      if (end < lines.length) {
        i = end;
        special = true;
      }
    } else if (/^ {0,3}\$\$/.test(lines[i])) {
      special = true;
    } else if (htmlBlockStart.test(lines[i])) {
      // An HTML block runs through the next blank line.
      while (i + 1 < lines.length && lines[i + 1].trim()) i++;
      special = true;
    }
    const raw = lines.slice(start, i + 1).join("");
    if (special) {
      const id: string = "zenn-studio-" + token + "-" + blocks.length;
      blocks.push({ id, raw });
      markdown += "```zenn-preserved\n" + id + "\n```\n";
    } else markdown += raw;
  }
  return { markdown, blocks };
}

export function restoreMarkdown(markdown: string, blocks: ProtectedBlock[]): string {
  for (const { id, raw } of blocks) {
    const pattern = new RegExp(
      "(?:`{3,}|~{3,})zenn-preserved[^\\n]*\\n" +
        id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        "\\s*\\n(?:`{3,}|~{3,})(?:\\n|$)",
      "g",
    );
    if ([...markdown.matchAll(pattern)].length !== 1)
      throw Error(
        "保護されたZenn記法が変更されています。元に戻す操作で復元してください。Zenn記法はMarkdownモードで編集できます。",
      );
    // A block that ended the body has no final newline; give it one only if text follows it.
    markdown = markdown.replace(pattern, (marker, at: number, whole: string) =>
      raw.endsWith("\n") || at + marker.length >= whole.length ? raw : raw + "\n",
    );
  }
  return markdown;
}

function printEmbeds(line: string) {
  const urlToken = /[^\s)]+/y;
  let rendered = "";
  let copied = 0;
  let bracket = -1;
  let urlEnd = -1;
  for (const match of line.matchAll(/@\[/g)) {
    if (match.index < copied) continue;
    const label = match.index + 2;
    if (bracket < label) bracket = line.indexOf("]", label);
    if (bracket < 0) break;
    if (bracket === label || line[bracket + 1] !== "(") continue;
    const url = bracket + 2;
    const scheme = line.startsWith("https://", url) ? 8 : line.startsWith("http://", url) ? 7 : 0;
    if (!scheme) continue;
    // Overlapping candidates can share the same URL token's end.
    if (url >= urlEnd) {
      urlToken.lastIndex = url;
      urlToken.exec(line);
      urlEnd = urlToken.lastIndex;
    }
    if (urlEnd <= url + scheme || line[urlEnd] !== ")") continue;
    rendered += line.slice(copied, match.index) + line.slice(label, bracket) + ": ";
    rendered += line.slice(url, urlEnd);
    copied = urlEnd + 1;
  }
  return rendered + line.slice(copied);
}

// Convert web-only containers to ordinary print paragraphs, leaving code examples intact.
export function printMarkdown(source: string): string {
  const { metadata, body } = splitManuscript(source);
  let code: RegExpExecArray | null | undefined;
  const lines = body.split("\n").map((line: string) => {
    const f = fence(line);
    if (f) {
      if (!code) {
        code = f;
        return line.replace(/^([ \t]*[`~]{3,})([^\s:]+):[^\s]+/, "$1$2");
      }
      if (f[1][0] === code[1][0] && f[1].length >= code[1].length && !f[2].trim()) code = null;
      return line;
    }
    if (code) return line;
    const colons = /^:{3,}/.exec(line.trimStart());
    if (colons) {
      const contents = line.trimStart().slice(colons[0].length).replace(/\r$/, "").trimStart();
      if (!contents) return "";
      const kind = /^(?:message(?:\s+alert)?|details)(?=\s|$)/.exec(contents);
      if (kind) {
        const title = contents.slice(kind[0].length).trimStart();
        return title ? "**" + title + "**" : "";
      }
    }
    return printEmbeds(line);
  });
  return metadata + lines.join("\n");
}

export {
  checkSuggestion,
  notationProblem,
  protectedSources,
  technicalEditingGuide,
  zennNotationGuide,
  type SuggestionFailure,
} from "./suggestion.ts";

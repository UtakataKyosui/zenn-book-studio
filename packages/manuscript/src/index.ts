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
    } else if (/^\s*:::/.test(lines[i])) {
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
    } else if (
      /^\s*(?:@\[|\$\$|<[/!A-Za-z])/.test(lines[i]) ||
      /!\[[^\]]*\]\([^\n]*\s=\d/.test(lines[i])
    ) {
      // Raw HTML and math blocks may span several lines; preserve through the next blank line.
      while (i + 1 < lines.length && lines[i + 1].trim()) i++;
      special = true;
    }
    const raw = lines.slice(start, i + 1).join("");
    if (special) {
      const id: string = "zenn-studio-" + token + "-" + blocks.length;
      blocks.push({ id, raw });
      markdown += "\n```zenn-preserved\n" + id + "\n```\n\n";
    } else markdown += raw;
  }
  return { markdown, blocks };
}

export function restoreMarkdown(markdown: string, blocks: ProtectedBlock[]): string {
  for (const { id, raw } of blocks) {
    const pattern = new RegExp(
      "(?:`{3,}|~{3,})zenn-preserved[^\\n]*\\n" + id + "\\s*\\n(?:`{3,}|~{3,})(?:\\n|$)",
      "g",
    );
    if ([...markdown.matchAll(pattern)].length !== 1)
      throw Error(
        "保護されたZenn記法が変更されています。元に戻す操作で復元してください。Zenn記法はMarkdownモードで編集できます。",
      );
    markdown = markdown.replace(pattern, () => (raw.endsWith("\n") ? raw : raw + "\n"));
  }
  return markdown;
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
    if (/^\s*:{3,}\s*$/.test(line)) return "";
    const container = /^\s*:{3,}\s*(message(?:\s+alert)?|details)(?:\s+(.*))?$/.exec(
      line.replace(/\r$/, ""),
    );
    if (container) return container[2] ? "**" + container[2] + "**" : "";
    return line.replace(/@\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2");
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

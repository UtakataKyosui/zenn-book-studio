/** A short, human label for a Zenn block the WYSIWYG editor keeps as a marker. */
export function preservedLabel(raw: string) {
  const lines = raw.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  const first = lines[0]?.trim() ?? "";
  const excerpt = (text: string | undefined) => {
    const value = (text ?? "").replace(/\s+/g, " ").trim();
    return value.length > 40 ? value.slice(0, 40) + "…" : value;
  };
  const container = /^(:{3,})\s*(message(?:\s+alert)?|details)?\s*(.*)$/.exec(first);
  if (container) {
    const body = excerpt(lines.slice(1).find((line) => line.trim() && !/^:{3,}\s*$/.test(line)));
    if (container[2] === "message alert") return `警告メッセージ「${body}」`;
    if (container[2] === "message") return `メッセージ「${body}」`;
    if (container[2] === "details") return `折りたたみ「${excerpt(container[3]) || body}」`;
    return `Zenn のブロック「${body}」`;
  }
  const fence = /^(`{3,}|~{3,})([^:\s]*):(\S+)/.exec(first);
  if (fence) return `コード（${fence[3]}）`;
  if (first.startsWith("$$")) return "数式ブロック";
  const embed = /^@\[(\w+)\]/.exec(first);
  if (embed) return `埋め込み（${embed[1]}）`;
  if (first.startsWith("<")) return "HTML";
  if (/!\[[^\]]*\]\([^)]*\s=\d/.test(first)) return "画像（幅指定あり）";
  return `Zenn 記法「${excerpt(first)}」`;
}

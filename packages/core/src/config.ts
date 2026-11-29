import { parse, parseDocument, stringify } from "yaml";

export { parseDocument, stringify };
const slug = /^[a-z0-9][a-z0-9._-]*$/;

export function validateSource(id: string, source: string) {
  if (!id.endsWith(".yaml")) return;
  const config = parse(source);
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw Error("設定はYAMLオブジェクトで指定してください");
  if (id.endsWith("/config.yaml")) {
    if (
      typeof config.title !== "string" ||
      !Array.isArray(config.chapters) ||
      !config.chapters.every((s: unknown) => typeof s === "string" && slug.test(s))
    )
      throw Error("config.yaml に title と章名の配列 chapters を指定してください");
  } else if (id.endsWith("/print.yaml")) {
    if (
      (config.size !== undefined && !["B5", "A5"].includes(config.size)) ||
      ["title", "author", "edition", "colophon", "fontDir"].some(
        (k) => config[k] !== undefined && typeof config[k] !== "string",
      )
    )
      throw Error("print.yaml の判型・文字列設定を確認してください");
    if (config.fontDir)
      throw Error("オンライン版では同梱の日本語フォントを使用します。fontDirを削除してください");
  }
}

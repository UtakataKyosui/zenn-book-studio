import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { typstSource, type PrintBook } from "./typst.ts";
export { typstSource, type PrintBook, type PrintDesign } from "./typst.ts";

const workspace = "/zenn-book-studio";

/**
 * Typesets the book with Typst. Every piece of manuscript text is written as a Typst
 * string literal (`#"..."`), so markup and code in the manuscript are never evaluated.
 */
export async function renderTypst(
  book: PrintBook,
  extraFontPaths: string[] = [],
): Promise<Uint8Array> {
  const { NodeCompiler } = await import("@myriaddreamin/typst-ts-node-compiler");
  const fontPaths = [...(book.fontDir ? [book.fontDir] : []), ...extraFontPaths];
  const compiler = NodeCompiler.create({
    workspace,
    fontArgs: fontPaths.length ? [{ fontPaths }] : [],
  });
  const images = new Map<string, string>();
  const source = typstSource(book, (src) => {
    const path = book.image(src);
    if (!path) return null;
    let shadow = images.get(path);
    if (!shadow) {
      shadow = "/images/" + images.size + extname(path).toLowerCase();
      images.set(path, shadow);
      compiler.mapShadow(workspace + shadow, readFileSync(path));
    }
    return shadow;
  });
  const result = compiler.compile({ mainFileContent: source });
  const diagnostics = result.takeDiagnostics();
  if (!result.result) {
    const messages = diagnostics?.shortDiagnostics.map((d: { message: string }) => d.message) ?? [];
    throw Error("Typstで組版できません: " + messages.join(" / "));
  }
  return compiler.pdf(result.result);
}

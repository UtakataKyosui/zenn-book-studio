import { validateCover } from "../../shared/book-cover";

/** Zenn recommends 500x700 and resizes other sizes to it; drawing at twice that keeps the text sharp. */
const width = 1000;
const height = 1400;
const margin = 120;
const fontUrl = "/vendor/typst/v0.7.0-noto2.003/NotoSerifJP-Bold.otf";
const fontFamily = "StudioCoverSerif";
const minSize = 16;

async function loadCoverFont() {
  try {
    const face = new FontFace(fontFamily, `url(${fontUrl})`, { weight: "700" });
    document.fonts.add(await face.load());
    return `"${fontFamily}", serif`;
  } catch {
    return "serif";
  }
}

/** Breaks the title at any character, since Japanese has no spaces to break at. */
function wrap(context: CanvasRenderingContext2D, title: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const character of title) {
    if (character === "\n") {
      lines.push(line);
      line = "";
    } else if (line && context.measureText(line + character).width > maxWidth) {
      lines.push(line);
      line = character;
    } else {
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A hue taken from the title, so each book gets its own colour and the same title always gets the same cover. */
function hue(title: string) {
  let hash = 0;
  for (const character of title) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return hash % 360;
}

/** A plain title cover as a PNG, for books that have none. */
export async function generateCoverPng(title: string): Promise<Uint8Array> {
  const family = await loadCoverFont();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw Error("このブラウザでは表紙を生成できません");
  const base = hue(title);
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, `hsl(${base} 55% 32%)`);
  background.addColorStop(1, `hsl(${(base + 40) % 360} 60% 18%)`);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "rgb(255 255 255 / 0.55)";
  context.lineWidth = 6;
  context.strokeRect(48, 48, width - 96, height - 96);

  const text = title.trim() || "無題の本";
  const maxWidth = width - margin * 2;
  const available = height - margin * 2;
  let size = 120;
  let lines: string[] = [];
  for (; size >= minSize; size -= 4) {
    context.font = `700 ${size}px ${family}`;
    lines = wrap(context, text, maxWidth);
    const orphan = lines.length > 1 && lines.at(-1)!.length === 1;
    if (lines.length * size * 1.4 <= available && (!orphan || size - 4 < minSize)) break;
  }
  if (size < minSize) throw Error("タイトルが長すぎて表紙に収まりません");
  const lineHeight = size * 1.4;
  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  const top = (height - lineHeight * lines.length) / 2 + lineHeight / 2;
  lines.forEach((line, index) => {
    context.fillText(line, width / 2, top + index * lineHeight, maxWidth);
  });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw Error("表紙の画像を作成できませんでした");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  validateCover(bytes);
  return bytes;
}

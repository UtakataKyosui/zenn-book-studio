import { expect, test } from "vite-plus/test";
import {
  decodeImage,
  detectImage,
  imageStem,
  maxImageBytes,
  newImagePath,
} from "../src/shared/image-upload.ts";

const bytes = (...values: number[]) => Uint8Array.from([...values, ...new Array(20).fill(0)]);

test("画像の形式をファイルの先頭から判定する", () => {
  expect(detectImage(bytes(137, 80, 78, 71, 13, 10, 26, 10))).toBe("png");
  expect(detectImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpg");
  expect(detectImage(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBe("gif");
  expect(detectImage(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe(
    "webp",
  );
});

test("画像以外と大きすぎる画像は受け付けない", () => {
  expect(() => detectImage(new TextEncoder().encode("<svg></svg>"))).toThrow(
    "PNG・JPEG・GIF・WebP",
  );
  expect(() => detectImage(new Uint8Array(maxImageBytes + 1))).toThrow("4MB以下");
  expect(() => decodeImage("***")).toThrow("画像データ");
});

test("ファイル名を Zenn で使える名前にする", () => {
  expect(imageStem("My Photo (1).PNG")).toBe("My-Photo-1");
  expect(imageStem("../../secret/photo.jpg")).toBe("photo");
  expect(imageStem("スクリーン.png")).toBe("image");
  expect(imageStem("")).toBe("image");
});

test("使われていない名前を選ぶ", () => {
  const taken = new Set(["images/a.png", "images/a-2.png"]);
  expect(newImagePath("a.png", "png", (path) => taken.has(path))).toBe("images/a-3.png");
  expect(newImagePath("b.png", "webp", (path) => taken.has(path))).toBe("images/b.webp");
});

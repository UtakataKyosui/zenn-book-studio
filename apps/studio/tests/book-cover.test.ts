import { expect, test } from "vite-plus/test";
import { coverBase64, decodeCover, coverPath, validateCover } from "../src/shared/book-cover.ts";

export const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (character) => character.charCodeAt(0),
);

test("PNG cover upload preserves binary data and rejects non-images and oversized dimensions", () => {
  expect(decodeCover(coverBase64(png))).toEqual(png);
  expect(() => decodeCover("not-base64!")).toThrow();
  expect(() => validateCover(new TextEncoder().encode("<svg></svg>"))).toThrow(/PNG/);
  const huge = png.slice();
  new DataView(huge.buffer).setUint32(16, 100_000);
  expect(() => validateCover(huge)).toThrow(/サイズ/);
  expect(() => coverPath("../other")).toThrow();
});

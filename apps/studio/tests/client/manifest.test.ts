import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";

const publicDir = new URL("../../public/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", publicDir), "utf8")) as {
  icons: { src: string; sizes: string; purpose?: string }[];
  screenshots: { src: string; sizes: string; form_factor?: string; label?: string }[];
};

test("アイコンは any と maskable を別の項目に分けて宣言する", () => {
  // "any maskable" in one entry makes browsers warn and can crop the icon on Android.
  expect(manifest.icons.some((icon) => icon.purpose?.includes(" "))).toBe(false);
  for (const purpose of ["any", "maskable"])
    for (const sizes of ["192x192", "512x512"])
      expect(manifest.icons).toContainEqual(expect.objectContaining({ purpose, sizes }));
});

test("スクリーンショットは実在し、デスクトップ用の wide として宣言する", () => {
  expect(manifest.screenshots.length).toBeGreaterThan(0);
  for (const shot of manifest.screenshots) {
    expect(shot.form_factor).toBe("wide");
    expect(shot.label).toBeTruthy();
    expect(existsSync(new URL(shot.src.slice(1), publicDir))).toBe(true);
  }
});

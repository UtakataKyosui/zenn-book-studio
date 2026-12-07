import { expect, test } from "vite-plus/test";
import { isSelectionVisible, placeBubble } from "../../src/client/lib/selection-bubble.ts";

const bubble = { width: 220, height: 52 };
const viewport = { left: 0, top: 0, width: 390, height: 700 };
const line = (top: number, left = 100, right = 200) => ({
  top,
  left,
  right,
  bottom: top + 24,
});

test("選択範囲の下に、選択範囲の中央へ合わせて置く", () => {
  const place = placeBubble({ first: line(100), last: line(100), bubble, viewport });
  expect(place).toEqual({ top: 124 + 28, left: 150 - 110, placement: "below" });
});

test("複数行の選択では最後の行の下に置く", () => {
  const place = placeBubble({
    first: line(100, 40, 300),
    last: line(148, 40, 120),
    bubble,
    viewport,
  });
  expect(place.placement).toBe("below");
  expect(place.top).toBe(172 + 28);
  expect(place.left).toBe(8);
});

test("画面の左右端からはみ出さない", () => {
  const left = placeBubble({ first: line(100, 0, 20), last: line(100, 0, 20), bubble, viewport });
  expect(left.left).toBe(8);
  const right = placeBubble({
    first: line(100, 370, 390),
    last: line(100, 370, 390),
    bubble,
    viewport,
  });
  expect(right.left).toBe(390 - 8 - 220);
});

test("下に収まらないときは OS のメニューを避けて選択範囲の上に置く", () => {
  const place = placeBubble({ first: line(600), last: line(630), bubble, viewport });
  expect(place.placement).toBe("above");
  expect(place.top).toBe(600 - 60 - 52);
});

test("上にも下にも収まらないときは見えている範囲の下端に寄せる", () => {
  const place = placeBubble({ first: line(10), last: line(660), bubble, viewport });
  expect(place.placement).toBe("inside");
  expect(place.top).toBe(700 - 8 - 52);
});

test("キーボードで visualViewport が縮むと、見えている範囲に合わせて置き直す", () => {
  const keyboard = { left: 0, top: 0, width: 390, height: 400 };
  const place = placeBubble({ first: line(340), last: line(340), bubble, viewport: keyboard });
  expect(place.placement).toBe("above");
  expect(place.top).toBe(340 - 60 - 52);
});

test("ズームで visualViewport の原点がずれても、その原点を基準にする", () => {
  const shifted = { left: 50, top: 300, width: 200, height: 400 };
  const place = placeBubble({
    first: line(320, 60, 80),
    last: line(320, 60, 80),
    bubble: { width: 180, height: 52 },
    viewport: shifted,
  });
  expect(place.left).toBe(58);
  expect(place.top).toBe(344 + 28);
});

test("見えている範囲の外へ出た選択範囲では Tooltip を出さない", () => {
  expect(isSelectionVisible(line(100), line(100), viewport)).toBe(true);
  expect(isSelectionVisible(line(-300), line(-100), viewport)).toBe(false);
  expect(isSelectionVisible(line(800), line(900), viewport)).toBe(false);
  expect(isSelectionVisible(line(-50), line(300), viewport)).toBe(true);
  const editor = { ...viewport, top: 160, height: 200 };
  expect(isSelectionVisible(line(100), line(100), editor)).toBe(false);
  expect(isSelectionVisible(line(200), line(200), editor)).toBe(true);
  expect(isSelectionVisible(line(200), line(200), { ...editor, width: 0 })).toBe(false);
});

test("上を優先すると、選択範囲の上に小さな間隔で置く", () => {
  const place = placeBubble({
    first: line(300),
    last: line(300),
    bubble,
    viewport,
    prefer: "above",
    aboveGap: 8,
  });
  expect(place).toEqual({ top: 300 - 8 - 52, left: 150 - 110, placement: "above" });
});

test("上を優先しても、上に入らなければ下に置く", () => {
  const place = placeBubble({ first: line(10), last: line(10), bubble, viewport, prefer: "above" });
  expect(place.placement).toBe("below");
});
